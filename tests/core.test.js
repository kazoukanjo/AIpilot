import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import { initDatabase } from '../src/storage/database.js';
import { SecurityVault } from '../src/security/vault.js';
import { DocumentEngine } from '../src/engines/documentEngine.js';
import { AnswerEngine } from '../src/engines/answerEngine.js';

describe('AutoPilot AI Core Modules', () => {
  let db;

  beforeEach(() => {
    db = initDatabase(':memory:');
  });

  it('SecurityVault: mã hóa và giải mã AES-256-GCM chính xác', () => {
    const vault = new SecurityVault(db, 15);
    vault.unlock('MyMasterPass123!');
    const cipher = vault.encrypt({ username: 'student@hust.edu.vn', note: 'LMS' });
    expect(cipher).not.toContain('student@hust.edu.vn');
    const plain = vault.decrypt(cipher);
    expect(plain.username).toBe('student@hust.edu.vn');
    vault.lock();
    expect(vault.isUnlocked()).toBe(false);
  });

  it('DocumentEngine & AnswerEngine: nạp Answer Bank, phát hiện trùng lặp và khớp câu hỏi', async () => {
    const docEngine = new DocumentEngine(db);
    const answerEngine = new AnswerEngine(db);

    const samplePath = path.resolve('examples/sample_answer_bank.json');
    expect(fs.existsSync(samplePath)).toBe(true);

    const res1 = await docEngine.ingestFile(samplePath, 'answer_bank', 'default');
    expect(res1.count).toBeGreaterThan(0);

    // Nạp lại lần 2 để kiểm tra Duplicate Question Detection
    const res2 = await docEngine.ingestFile(samplePath, 'answer_bank', 'default');
    expect(res2.duplicatesSkipped).toBe(res1.count);

    const match = answerEngine.searchAnswerBank('Giao thức nào dùng để truyền tải trang web bảo mật?');
    expect(match).not.toBeNull();
    expect(match.answer).toBe('HTTPS');
    expect(match.confidence).toBeGreaterThanOrEqual(65);
  });
});
