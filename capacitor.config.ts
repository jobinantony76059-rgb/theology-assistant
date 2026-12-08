import type { CapacitorConfig } from '@capacitor/cli';

// The app id decides where the phone keeps the downloaded offline brain and chats.
// Never change it after the first APK is given, or that data is lost.
const config: CapacitorConfig = {
  appId: 'org.theologyassistant.study',
  appName: 'Theology Assistant',
  webDir: 'dist',
  backgroundColor: '#000000',
  android: { allowMixedContent: false },
};

export default config;
