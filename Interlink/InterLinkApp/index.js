/**
 * @format
 */

import 'react-native-gesture-handler';
import { enableScreens } from 'react-native-screens';
import { AppRegistry } from 'react-native';
import App from './App';
import { name as appName } from './app.json';
import { registerGlobals } from '@livekit/react-native';

enableScreens(true);
try {
  registerGlobals();
} catch (e) {
  console.warn('registerGlobals error:', e);
}

AppRegistry.registerComponent(appName, () => App);
