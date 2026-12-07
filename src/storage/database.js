import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

export function ensureDirectories(baseDir = process.cwd()) {
  const dirs = [
    'data',
    'data/accounts',
    'data/documents',
    'data/knowledge_base',
    'data/answer_bank',
    'data/history',
    'data/sessions',
    'logs',
    'cache',
    'exports'
  ];
  for (const d of dirs) {
    const full = path.join(baseDir, d);
    if (!fs.existsSync(full)) fs.mkdirSync(full, { recursive: true });
  }
}

export function initDatabase(customDbPath = null) {
  if (!customDbPath) ensureDirectories();
  const dbPath = customDbPath || path.resolve('data', 'autopilot.db');
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL,
      category TEXT CHECK(category IN ('answer_bank', 'knowledge_base')) NOT NULL,
      profile TEXT DEFAULT 'default',
      filepath TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS answer_bank (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id INTEGER,
      question TEXT NOT NULL,
      question_hash TEXT,
      answer TEXT NOT NULL,
      keywords TEXT DEFAULT '',
      profile TEXT DEFAULT 'default',
      FOREIGN KEY(document_id) REFERENCES documents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS knowledge_chunks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id INTEGER,
      content TEXT NOT NULL,
      profile TEXT DEFAULT 'default',
      FOREIGN KEY(document_id) REFERENCES documents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      website_url TEXT NOT NULL,
      encrypted_payload TEXT NOT NULL,
      session_name TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      url TEXT,
      question TEXT NOT NULL,
      suggested_answer TEXT NOT NULL,
      source TEXT NOT NULL,
      confidence REAL NOT NULL,
      explanation TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  const setDefault = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  setDefault.run('allow_ai_solver', process.env.ALLOW_AI_SOLVER || 'true');
  setDefault.run('default_profile', 'default');
  setDefault.run('confidence_threshold', '65');

  return db;
}

export function exportBackup(db, outputPath) {
  const payload = {
    version: '1.0.0',
    exported_at: new Date().toISOString(),
    documents: db.prepare('SELECT * FROM documents').all(),
    answer_bank: db.prepare('SELECT * FROM answer_bank').all(),
    knowledge_chunks: db.prepare('SELECT * FROM knowledge_chunks').all(),
    history: db.prepare('SELECT * FROM history').all(),
    settings: db.prepare('SELECT * FROM settings').all()
  };
  const resolved = path.resolve(outputPath || path.join('exports', `backup_${Date.now()}.json`));
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, JSON.stringify(payload, null, 2), 'utf8');
  return resolved;
}

export function importBackup(db, backupPath) {
  const resolved = path.resolve(backupPath);
  if (!fs.existsSync(resolved)) throw new Error(`Không tìm thấy file backup: ${resolved}`);
  const data = JSON.parse(fs.readFileSync(resolved, 'utf8'));

  const restoreTx = db.transaction(() => {
    const insertDoc = db.prepare(
      'INSERT OR IGNORE INTO documents (id, filename, category, profile, filepath, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const d of data.documents || []) {
      insertDoc.run(d.id, d.filename, d.category, d.profile, d.filepath, d.created_at);
    }

    const insertQA = db.prepare(
      'INSERT OR IGNORE INTO answer_bank (id, document_id, question, question_hash, answer, keywords, profile) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    for (const q of data.answer_bank || []) {
      insertQA.run(q.id, q.document_id, q.question, q.question_hash || '', q.answer, q.keywords || '', q.profile);
    }

    const insertChunk = db.prepare(
      'INSERT OR IGNORE INTO knowledge_chunks (id, document_id, content, profile) VALUES (?, ?, ?, ?)'
    );
    for (const c of data.knowledge_chunks || []) {
      insertChunk.run(c.id, c.document_id, c.content, c.profile);
    }

    const insertSetting = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
    for (const s of data.settings || []) {
      insertSetting.run(s.key, s.value);
    }
  });

  restoreTx();
  return {
    documents: (data.documents || []).length,
    answer_bank: (data.answer_bank || []).length,
    knowledge_chunks: (data.knowledge_chunks || []).length
  };
}
