import 'dotenv/config';
import { initDatabase } from './storage/database.js';
import { SecurityVault } from './security/vault.js';
import { DocumentEngine } from './engines/documentEngine.js';
import { AnswerEngine } from './engines/answerEngine.js';
import { BrowserEngine } from './engines/browserEngine.js';
import { PluginManager } from './plugins/pluginManager.js';
import { TerminalUI } from './cli/terminal.js';

async function bootstrap() {
  const db = initDatabase();
  const vault = new SecurityVault(db, Number(process.env.VAULT_AUTO_LOCK_MINUTES) || 15);
  const docEngine = new DocumentEngine(db);
  const answerEngine = new AnswerEngine(db);
  const browserEngine = new BrowserEngine();
  const pluginManager = new PluginManager();
  await pluginManager.loadPlugins();

  const cli = new TerminalUI({
    db,
    docEngine,
    answerEngine,
    browserEngine,
    vault,
    pluginManager
  });

  cli.start();
}

bootstrap();
