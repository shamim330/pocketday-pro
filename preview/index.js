import { AppRegistry } from 'react-native';
import App, { navRef } from '../App';
import * as state from '../src/state/app'; import * as L from '../src/db/ledger'; import * as P from '../src/db/planning';
window.PD = { state, L, P, navRef };
AppRegistry.registerComponent('x', () => App); AppRegistry.runApplication('x', { rootTag: document.getElementById('root') });
import { THEMES } from '../src/ui/themes'; window.PD.layout = id => THEMES.find(t => t.id === id).layout;
