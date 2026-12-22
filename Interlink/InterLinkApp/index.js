/**
 * @format
 */

import 'react-native-gesture-handler';
import { enableScreens } from 'react-native-screens';
import { AppRegistry } from 'react-native';
import { getMessaging, setBackgroundMessageHandler } from '@react-native-firebase/messaging';
import App from './App';
import { name as appName } from './app.json';
import { registerGlobals } from 'react-native-webrtc';

try {
  setBackgroundMessageHandler(getMessaging(), async (_remoteMessage) => {
    // System tray notification is displayed automatically by FCM when notification payload is present
  });
} catch (e) {
  console.warn('FCM background handler registration warning:', e);
}

enableScreens(true);
try {
  registerGlobals();
} catch (e) {
  console.warn('registerGlobals error:', e);
}

AppRegistry.registerComponent(appName, () => App);
