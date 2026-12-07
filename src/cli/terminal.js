import readline from 'readline';
import ora from 'ora';
import { theme } from '../config/theme.js';
import { exportBackup, importBackup } from '../storage/database.js';

const COMMANDS = [
  'help', 'status', 'upload', 'files', 'ocr', 'accounts', 'connect',
  'login', 'analyze', 'solve', 'fill', 'undo', 'review', 'history',
  'settings', 'backup', 'restore', 'clear', 'exit'
];

export class TerminalUI {
  constructor({ db, docEngine, answerEngine, browserEngine, vault, pluginManager }) {
    this.db = db;
    this.docEngine = docEngine;
    this.answerEngine = answerEngine;
    this.browserEngine = browserEngine;
    this.vault = vault;
    this.pluginManager = pluginManager;
    this.lastQuestions = [];
    this.lastPlan = [];
  }

  showBanner() {
    console.clear();
    console.log(theme.accent('╔══════════════════════════════════════════════╗'));
    console.log(theme.accent('║             AUTOPILOT AI v1.0                ║'));
    console.log(theme.accent('║       INTELLIGENT ANSWER ASSISTANT           ║'));
    console.log(theme.accent('╚══════════════════════════════════════════════╝\n'));
    theme.logSystem('Initializing...');
    theme.logSuccess('Local database connected.');
    theme.logSuccess('AI engine initialized.\n');
  }

  ask(question) {
    return new Promise((resolve) => this.rl.question(theme.primary(question), resolve));
  }

  start() {
    this.showBanner();
    this.rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      prompt: theme.accent('autopilot> '),
      completer: (line) => {
        const hits = COMMANDS.filter((c) => c.startsWith(line));
        return [hits.length ? hits : COMMANDS, line];
      }
    });

    this.rl.prompt();
    this.rl.on('line', async (line) => {
      const input = line.trim();
      if (input) await this.handleCommand(input);
      this.rl.prompt();
    });

    this.rl.on('SIGINT', async () => {
      theme.logWarning('\nĐang hủy tác vụ và đóng trình duyệt an toàn...');
      await this.browserEngine.close();
      process.exit(0);
    });
  }

  async handleCommand(input) {
    const [cmd, ...args] = input.split(/\s+/);
    const command = cmd.toLowerCase();

    try {
      switch (command) {
        case 'help':
          console.log(theme.primary(`
  help                                    Hiển thị hướng dẫn
  status                                  Kiểm tra trạng thái hệ thống
  upload <path> [answer_bank|knowledge_base] [profile]
  files                                   Quản lý tài liệu đã nạp
  ocr <image_path>                        Đọc câu hỏi từ hình ảnh
  accounts [unlock|lock|list|add|delete]  Quản lý tài khoản mã hóa
  connect <URL> [session_name]            Truy cập website (Playwright)
  login [session_name]                    Lưu phiên đăng nhập hiện tại
  analyze                                 Phân tích câu hỏi trên trang
  solve [profile]                         Giải & đối chiếu đáp án
  review                                  Xem trước (Preview) kết quả
  fill                                    Điền đáp án (KHÔNG tự động Submit)
  undo                                    Hoàn tác thao tác điền gần nhất
  history [limit]                         Xem lịch sử hoạt động
  settings [key] [value]                  Cấu hình hệ thống
  backup [path]                           Sao lưu dữ liệu local
  restore <backup_file>                   Phục hồi dữ liệu
  clear                                   Xóa màn hình Terminal
  exit                                    Thoát chương trình`));
          break;

        case 'status': {
          const docs = this.db.prepare('SELECT COUNT(*) as c FROM documents').get().c;
          const qa = this.db.prepare('SELECT COUNT(*) as c FROM answer_bank').get().c;
          const chunks = this.db.prepare('SELECT COUNT(*) as c FROM knowledge_chunks').get().c;
          const accs = this.db.prepare('SELECT COUNT(*) as c FROM accounts').get().c;
          theme.logInfo(`Documents: ${docs} | Answer Bank Q&A: ${qa} | Knowledge Chunks: ${chunks}`);
          theme.logInfo(`Accounts: ${accs} | Vault: ${this.vault.isUnlocked() ? 'UNLOCKED' : 'LOCKED'}`);
          theme.logInfo(`Browser: ${this.browserEngine.currentUrl || 'Chưa kết nối'}`);
          break;
        }

        case 'upload': {
          const [targetPath, category = 'knowledge_base', profile = 'default'] = args;
          if (!targetPath) return theme.logError('Cú pháp: upload <path> [answer_bank|knowledge_base] [profile]');
          const spinner = ora('Đang xử lý và đánh chỉ mục tài liệu...').start();
          const res = await this.docEngine.ingestPath(targetPath, category, profile);
          spinner.stop();
          theme.logSuccess(`File uploaded successfully. Đã nạp ${res.count} mục (${res.type}).`);
          if (res.duplicatesSkipped) {
            theme.logWarning(`Đã bỏ qua ${res.duplicatesSkipped} câu hỏi trùng lặp.`);
          }
          break;
        }

        case 'files': {
          const rows = this.db.prepare('SELECT id, filename, category, profile, created_at FROM documents ORDER BY id DESC').all();
          if (!rows.length) return theme.logInfo('Chưa có tài liệu nào.');
          console.table(rows);
          break;
        }

        case 'ocr': {
          const [imgPath] = args;
          if (!imgPath) return theme.logError('Cú pháp: ocr <đường_dẫn_ảnh>');
          const spinner = ora('Đang nhận diện văn bản từ ảnh (Tesseract OCR)...').start();
          const text = await this.docEngine.extractTextFromImage(imgPath);
          spinner.stop();
          theme.logSuccess('OCR hoàn tất:');
          console.log(theme.primary(text));
          break;
        }

        case 'accounts': {
          const sub = (args[0] || 'list').toLowerCase();
          if (sub === 'unlock') {
            const pwd = await this.ask('Nhập Master Password: ');
            this.vault.unlock(pwd);
            theme.logSuccess('Vault đã mở khóa.');
          } else if (sub === 'lock') {
            this.vault.lock();
            theme.logSuccess('Vault đã khóa an toàn.');
          } else if (sub === 'list') {
            const list = this.vault.listAccounts();
            if (!list.length) return theme.logInfo('Chưa có tài khoản nào.');
            console.log(theme.accent('\nACCOUNT MANAGER'));
            list.forEach((a, i) => console.log(theme.primary(`[${i + 1}] ${a.name} (${a.website_url}) -> session: ${a.session_name}`)));
          } else if (sub === 'add') {
            if (!this.vault.isUnlocked()) return theme.logWarning('Hãy mở khóa Vault trước: accounts unlock');
            const name = await this.ask('Tên tài khoản (vd: LMS): ');
            const url = await this.ask('URL website: ');
            const username = await this.ask('Email/Username: ');
            const password = await this.ask('Mật khẩu (để trống nếu chỉ dùng phiên): ');
            const note = await this.ask('Ghi chú (không bắt buộc): ');
            this.vault.addAccount(name.trim(), url.trim(), username.trim(), password, note.trim());
            theme.logSuccess(`Đã lưu tài khoản "${name}" (mã hóa AES-256-GCM).`);
          } else if (sub === 'use') {
            if (!this.vault.isUnlocked()) return theme.logWarning('Hãy mở khóa Vault trước: accounts unlock');
            const name = args.slice(1).join(' ');
            if (!name) return theme.logError('Cú pháp: accounts use <tên_tài_khoản>');
            const acc = this.vault.getAccountByName(name);
            if (!acc) return theme.logError(`Không tìm thấy tài khoản "${name}".`);

            if (!this.browserEngine.page) {
              const spinner = ora(`Đang mở ${acc.website_url}...`).start();
              await this.browserEngine.connect(acc.website_url, acc.session_name);
              spinner.stop();
              theme.logSuccess(`Đã truy cập website thành công (${this.browserEngine.currentUrl})`);
            }

            const res = await this.browserEngine.fillCredentials(acc.details.username, acc.details.password);
            theme.logSuccess(`Tự điền hoàn tất (Username: ${res.userFilled ? 'OK' : 'Không thấy ô'}, Password: ${res.passFilled ? 'OK' : 'Không thấy ô'}).`);
            theme.logWarning('Vui lòng tự kiểm tra CAPTCHA/MFA và nhấn nút Đăng nhập trên trình duyệt.');
          } else if (sub === 'delete') {
            const name = args.slice(1).join(' ');
            if (!name) return theme.logError('Cú pháp: accounts delete <tên_tài_khoản>');
            const ok = this.vault.deleteAccount(name);
            ok ? theme.logSuccess(`Đã xóa tài khoản "${name}".`) : theme.logWarning('Không tìm thấy tài khoản.');
          }
          break;
        }

        case 'connect': {
          const [url, session = 'default'] = args;
          if (!url) return theme.logError('Cú pháp: connect <URL> [session_name]');
          const spinner = ora(`Đang kết nối tới ${url}...`).start();
          const finalUrl = await this.browserEngine.connect(url, session);
          spinner.stop();
          theme.logSuccess(`Đã truy cập website thành công (${finalUrl})`);
          theme.logWarning('Nếu cần đăng nhập / CAPTCHA / MFA, vui lòng tự hoàn thành trên trình duyệt.');
          break;
        }

        case 'login': {
          const session = args[0] || this.browserEngine.activeSession;
          const savedPath = await this.browserEngine.saveSessionState(session);
          theme.logSuccess(`Đã lưu phiên đăng nhập an toàn tại: ${savedPath}`);
          break;
        }

        case 'analyze': {
          theme.logInfo('Analyzing questions...');
          this.lastQuestions = await this.browserEngine.analyzePage();
          theme.logSuccess(`Tìm thấy ${this.lastQuestions.length} câu hỏi trên trang.`);
          this.lastQuestions.forEach((q) => {
            console.log(theme.secondary(`  [${q.id}] (${q.type}) ${q.question.slice(0, 90)}`));
          });
          break;
        }

        case 'solve': {
          if (!this.lastQuestions.length) return theme.logWarning('Chưa có câu hỏi nào. Hãy chạy "analyze" trước.');
          const profile = args[0] || 'default';
          this.lastPlan = [];
          for (const q of this.lastQuestions) {
            theme.logInfo(`Đang phân tích câu [${q.id}]...`);
            const result = await this.answerEngine.solve(q, profile, this.browserEngine.currentUrl);
            this.lastPlan.push({ questionObj: q, result });
          }
          theme.logSuccess('Answer analysis completed. Chạy lệnh "review" để kiểm tra trước khi điền.');
          break;
        }

        case 'review': {
          if (!this.lastPlan.length) return theme.logInfo('Chưa có kết quả phân tích.');
          for (const item of this.lastPlan) {
            console.log(theme.primary(`\n[${item.questionObj.id}] ${item.questionObj.question}`));
            console.log(theme.success(`  → Đáp án: ${item.result.answer || 'Không xác định'} (Độ tin cậy: ${item.result.confidence}%)`));
            console.log(theme.secondary(`  → Nguồn: ${item.result.source}`));
            console.log(theme.secondary(`  → Giải thích: ${item.result.explanation}`));
          }
          break;
        }

        case 'fill': {
          if (!this.lastPlan.length) return theme.logWarning('Chưa có kế hoạch điền. Hãy chạy "solve" trước.');
          const count = await this.browserEngine.fillAnswers(this.lastPlan);
          theme.logSuccess(`Answers filled successfully (${count} trường).`);
          theme.logWarning('User confirmation required: Vui lòng tự kiểm tra trên trình duyệt và nhấn Submit.');
          break;
        }

        case 'undo': {
          const undone = await this.browserEngine.undoLastFill();
          theme.logSuccess(`Đã hoàn tác ${undone} thao tác điền.`);
          break;
        }

        case 'history': {
          const limit = Number(args[0]) || 10;
          const rows = this.db.prepare(
            'SELECT id, substr(question,1,45) as question, suggested_answer, source, confidence, created_at FROM history ORDER BY id DESC LIMIT ?'
          ).all(limit);
          if (!rows.length) return theme.logInfo('Chưa có lịch sử hoạt động.');
          console.table(rows);
          break;
        }

        case 'settings': {
          if (args.length === 0) {
            console.table(this.db.prepare('SELECT * FROM settings').all());
          } else if (args.length === 2) {
            this.db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(args[0], args[1]);
            theme.logSuccess(`Đã cập nhật cấu hình: ${args[0]} = ${args[1]}`);
          } else {
            theme.logError('Cú pháp: settings [key] [value]');
          }
          break;
        }

        case 'backup': {
          const out = exportBackup(this.db, args[0]);
          theme.logSuccess(`Đã sao lưu dữ liệu thành công tại: ${out}`);
          break;
        }

        case 'restore': {
          if (!args[0]) return theme.logError('Cú pháp: restore <đường_dẫn_file_backup>');
          const stats = importBackup(this.db, args[0]);
          theme.logSuccess(`Phục hồi thành công: ${stats.documents} tài liệu, ${stats.answer_bank} Q&A, ${stats.knowledge_chunks} chunks.`);
          break;
        }

        case 'clear':
          this.showBanner();
          break;

        case 'exit':
          await this.browserEngine.close();
          process.exit(0);

        default: {
          const plugin = this.pluginManager?.getPlugin(command);
          if (plugin) {
            const output = await plugin.execute(args);
            theme.logSuccess(String(output));
          } else {
            theme.logError(`Lệnh không hợp lệ: "${cmd}". Gõ "help" để xem danh sách lệnh.`);
          }
        }
      }
    } catch (err) {
      theme.logError(err.message);
    }
  }
}
