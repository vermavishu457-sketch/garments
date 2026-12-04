/**
 * Area "tools" (completion wave). Merged by screens/registry.ts.
 *
 *   tools.notifications   Ctrl+Alt+N   Notifications
 *   tools.rewrite         Ctrl+Alt+R   Rewrite Data (result) {result}
 *   tools.build-info      Ctrl+Alt+B   Build Information
 *   tools.tdl             Ctrl+Alt+T   TDL & Add-On Details
 *
 * The calculator pane (Ctrl+N) and the other global keys live in ToolsLayer (mounted by the Shell).
 */
import type { GotoEntry, ScreenRegistry } from '../../core/screens';
import { BuildInfoScreen, NotificationsScreen, RewriteScreen, TdlScreen } from './screens';

export const screens: ScreenRegistry = {
  'tools.notifications': { title: 'Notifications', component: NotificationsScreen },
  'tools.rewrite': { title: 'Rewrite Data', component: RewriteScreen },
  'tools.build-info': { title: 'Build Information', component: BuildInfoScreen },
  'tools.tdl': { title: 'TDL & Add-On Details', component: TdlScreen },
};

const UTIL = 'Utilities';

export const gotoEntries: GotoEntry[] = [
  { label: 'Notifications', group: UTIL, screen: 'tools.notifications', keywords: 'ctrl+alt+n alerts' },
  {
    label: 'Build Information',
    group: UTIL,
    screen: 'tools.build-info',
    keywords: 'ctrl+alt+b version about',
  },
  { label: 'TDL & Add-On Details', group: UTIL, screen: 'tools.tdl', keywords: 'ctrl+alt+t tdl addon' },
];
