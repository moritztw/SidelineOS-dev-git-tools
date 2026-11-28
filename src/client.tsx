import { definierePlugin } from '@sidelineos/plugin-sdk';
import { DevGitToolsPanel } from './components/DevGitToolsPanel';
import { manifest } from './manifest';

const plugin = definierePlugin({
  manifest,
  SettingsPanel: DevGitToolsPanel,
});

export { manifest, DevGitToolsPanel };
export default plugin;
