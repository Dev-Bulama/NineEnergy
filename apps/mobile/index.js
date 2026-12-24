import 'react-native-gesture-handler';
/**
 * @format
 */

import { AppRegistry, LogBox } from 'react-native';
import Config from 'react-native-config';
import App from './App';
import { name as appName } from './app.json';

// Automated UI tests (Maestro in CI): development warnings would cover the tab bar.
if (Config.E2E === 'true') LogBox.ignoreAllLogs();

AppRegistry.registerComponent(appName, () => App);
