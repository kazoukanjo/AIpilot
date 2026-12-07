import crypto from 'crypto';

export class SecurityVault {
  constructor(db, autoLockMinutes = 15) {
    this.db = db;
    this.masterKey = null;
    this.lastActivity = Date.now();
    this.autoLockMs = autoLockMinutes * 60 * 1000;
  }

  unlock(masterPassword) {
    if (!masterPassword || masterPassword.length < 4) {
      throw new Error('Master Password phải có ít nhất 4 ký tự.');
    }
    const salt = crypto.createHash('sha256').update('autopilot-ai-vault-salt-v1').digest();
    this.masterKey = crypto.pbkdf2Sync(masterPassword, salt, 100000, 32, 'sha512');
    this.touch();
  }

  lock() {
    if (this.masterKey) {
      this.masterKey.fill(0);
      this.masterKey = null;
    }
  }

  touch() {
    this.lastActivity = Date.now();
  }

  isUnlocked() {
    if (!this.masterKey) return false;
    if (Date.now() - this.lastActivity > this.autoLockMs) {
      this.lock();
      return false;
    }
    this.touch();
    return true;
  }

  encrypt(plainObject) {
    if (!this.isUnlocked()) throw new Error('Vault đang khóa. Hãy chạy: accounts unlock');
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.masterKey, iv);
    const json = JSON.stringify(plainObject);
    let encrypted = cipher.update(json, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    const authTag = cipher.getAuthTag().toString('hex');
    return `${iv.toString('hex')}:${authTag}:${encrypted}`;
  }

  decrypt(payload) {
    if (!this.isUnlocked()) throw new Error('Vault đang khóa. Hãy chạy: accounts unlock');
    const parts = payload.split(':');
    if (parts.length !== 3) throw new Error('Dữ liệu mã hóa không hợp lệ.');
    const [ivHex, authTagHex, encrypted] = parts;
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.masterKey, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
    let decrypted = decipher.update(encrypted, 'utf8', 'utf8');
    decrypted += decipher.final('utf8');
    return JSON.parse(decrypted);
  }

  addAccount(name, websiteUrl, username, password = '', note = '') {
    const sessionName = name.toLowerCase().replace(/[^a-z0-9_-]/g, '_');
    const encryptedPayload = this.encrypt({
      username,
      password,
      note,
      updatedAt: new Date().toISOString()
    });
    this.db.prepare(
      'INSERT INTO accounts (name, website_url, encrypted_payload, session_name) VALUES (?, ?, ?, ?)'
    ).run(name, websiteUrl, encryptedPayload, sessionName);
    return { name, websiteUrl, sessionName };
  }

  listAccounts() {
    return this.db.prepare('SELECT id, name, website_url, session_name, created_at FROM accounts ORDER BY id ASC').all();
  }

  getAccountByName(name) {
    const row = this.db.prepare('SELECT * FROM accounts WHERE name = ?').get(name);
    if (!row) return null;
    const details = this.isUnlocked() ? this.decrypt(row.encrypted_payload) : null;
    return { ...row, details };
  }

  deleteAccount(name) {
    const res = this.db.prepare('DELETE FROM accounts WHERE name = ?').run(name);
    return res.changes > 0;
  }
}
