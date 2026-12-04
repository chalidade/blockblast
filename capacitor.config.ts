import type { CapacitorConfig } from '@capacitor/cli';

/**
 * IMPORTANT: change appId to your own reverse-domain ID BEFORE the first
 * `npx cap add android/ios`. It becomes your permanent Play Store package
 * name and App Store bundle ID and can never be changed after publishing.
 */
const config: CapacitorConfig = {
  appId: 'com.yourstudio.neonblockblast',
  appName: 'Neon Block Blast',
  webDir: 'dist',
  backgroundColor: '#090d16',
  android: {
    backgroundColor: '#090d16',
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
  ios: {
    backgroundColor: '#090d16',
    contentInset: 'never',
    scrollEnabled: false,
  },
  plugins: {
    SystemBars: {
      insetsHandling: 'css',
      style: 'DARK',
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#090d16',
      overlaysWebView: true,
    },
    SplashScreen: {
      launchShowDuration: 1200,
      launchAutoHide: false,
      backgroundColor: '#090d16',
      showSpinner: false,
      androidScaleType: 'CENTER_CROP',
      splashFullScreen: true,
      splashImmersive: true,
    },
    LocalNotifications: {
      // Add a white monochrome icon at android/app/src/main/res/drawable/ic_stat_neon.png
      // then uncomment the next line (Android shows a grey square for colour icons).
      // smallIcon: 'ic_stat_neon',
      iconColor: '#22d3ee',
    },
  },
};

export default config;
