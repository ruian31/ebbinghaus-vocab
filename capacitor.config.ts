import type { CapacitorConfig } from '@capacitor/cli';

const devServerUrl = process.env.CAP_SERVER_URL?.trim();

const config: CapacitorConfig = {
  appId: 'app.ebbinghaus.vocab',
  appName: '艾宾浩斯背单词',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    ...(devServerUrl
      ? {
          url: devServerUrl,
          cleartext: devServerUrl.startsWith('http://'),
        }
      : {}),
  },
  android: {
    backgroundColor: '#f6f7f9',
  },
  ios: {
    backgroundColor: '#f6f7f9',
    contentInset: 'never',
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: false,
      launchFadeOutDuration: 180,
      backgroundColor: '#f6f7f9',
      showSpinner: false,
      androidScaleType: 'CENTER_CROP',
    },
    StatusBar: {
      style: 'LIGHT',
      backgroundColor: '#f6f7f9',
    },
    LocalNotifications: {
      smallIcon: 'ic_stat_ebbinghaus',
      iconColor: '#2563eb',
    },
  },
};

export default config;
