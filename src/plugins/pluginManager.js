import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

export class PluginManager {
  constructor() {
    this.plugins = new Map();
  }

  async loadPlugins(pluginDir = path.resolve('src/plugins/custom')) {
    if (!fs.existsSync(pluginDir)) return [];
    const files = fs.readdirSync(pluginDir).filter((f) => f.endsWith('.js'));
    for (const file of files) {
      const mod = await import(pathToFileURL(path.join(pluginDir, file)).href);
      if (mod.default?.name && typeof mod.default?.execute === 'function') {
        this.plugins.set(mod.default.name, mod.default);
      }
    }
    return Array.from(this.plugins.keys());
  }

  getPlugin(name) {
    return this.plugins.get(name);
  }
}
