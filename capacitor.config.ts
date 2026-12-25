import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.buyerconnect.app',
  appName: 'Krishna Konnect',
  webDir: 'dist/buyer-tracker-mobile/browser',
  server: {
    androidScheme: 'https'
  },
  android: {
    allowMixedContent: false
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      // White, to match the logo splash image (android/app/src/main/res/drawable*/splash.png).
      backgroundColor: '#FFFFFF'
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#0F172A'
    }
  }
};

export default config;
