/**
 * @format
 */

// PD-020: must stay the first import (global error handlers, field console
// silencing) so no app module can throw or log before they are installed.
import './src/log/install';
import { AppRegistry } from 'react-native';
import AppRoot from './src/app/AppRoot';
import { name as appName } from './app.json';

AppRegistry.registerComponent(appName, () => AppRoot);
