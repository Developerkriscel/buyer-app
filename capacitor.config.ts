import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.buyerconnect.app',
  appName: 'Buyer Connect',
  webDir: 'dist/buyer-tracker-mobile/browser',
  server: {
    androidScheme: 'https'
  },
  android: {
    // The test API runs over plain http on the local network (see core/api-base.interceptor.ts).
    // Remove this once the API is served over https.
    allowMixedContent: true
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
