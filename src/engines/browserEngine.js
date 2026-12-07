import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';

export class BrowserEngine {
  constructor() {
    this.context = null;
    this.page = null;
    this.currentUrl = '';
    this.activeSession = 'default';
    this.undoStack = [];
  }

  validateUrl(url) {
    try {
      const parsed = new URL(url);
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new Error('Chỉ hỗ trợ giao thức http:// hoặc https://');
      }
      return parsed.toString();
    } catch {
      throw new Error(`URL không hợp lệ: "${url}"`);
    }
  }

  async connect(url, sessionName = 'default') {
    const validUrl = this.validateUrl(url);
    if (this.context) await this.close();

    this.activeSession = sessionName;
    const userDataDir = path.resolve('data/sessions', sessionName);
    if (!fs.existsSync(userDataDir)) fs.mkdirSync(userDataDir, { recursive: true });

    this.context = await chromium.launchPersistentContext(userDataDir, {
      headless: false,
      viewport: { width: 1280, height: 800 }
    });

    this.page = this.context.pages()[0] || (await this.context.newPage());
    await this.page.goto(validUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    this.currentUrl = this.page.url();
    return this.currentUrl;
  }

  async saveSessionState(sessionName = this.activeSession) {
    if (!this.context) throw new Error('Chưa có phiên trình duyệt nào đang mở.');
    const statePath = path.resolve('data/accounts', `${sessionName}_state.json`);
    await this.context.storageState({ path: statePath });
    return statePath;
  }

  async fillCredentials(username, password) {
    if (!this.page) throw new Error('Chưa kết nối website. Hãy chạy lệnh: connect <URL>');

    const userSelectors = [
      'input[type="email"]',
      'input[name*="user" i]',
      'input[name*="email" i]',
      'input[name*="login" i]',
      'input[id*="user" i]',
      'input[id*="email" i]',
      'input[type="text"]'
    ];
    const passSelectors = ['input[type="password"]'];

    let userFilled = false;
    let passFilled = false;

    if (username) {
      for (const sel of userSelectors) {
        const el = this.page.locator(sel).first();
        if (await el.isVisible().catch(() => false)) {
          await el.fill(username);
          userFilled = true;
          break;
        }
      }
    }

    if (password) {
      for (const sel of passSelectors) {
        const el = this.page.locator(sel).first();
        if (await el.isVisible().catch(() => false)) {
          await el.fill(password);
          passFilled = true;
          break;
        }
      }
    }

    return { userFilled, passFilled };
  }

  async analyzePage() {
    if (!this.page) throw new Error('Chưa kết nối website. Hãy chạy lệnh: connect <URL>');

    return await this.page.evaluate(() => {
      const results = [];
      const containers = document.querySelectorAll('form, fieldset, [role="listitem"], .question, .quiz-question, .form-group');
      const nodes = containers.length ? Array.from(containers) : [document.body];

      nodes.forEach((node, idx) => {
        const textEl = node.querySelector('legend, h1, h2, h3, h4, p, label, [role="heading"]');
        const questionText = textEl ? textEl.innerText.trim() : '';
        if (!questionText || questionText.length < 4) return;

        const radios = Array.from(node.querySelectorAll('input[type="radio"], input[type="checkbox"]'));
        const selects = Array.from(node.querySelectorAll('select'));
        const textInputs = Array.from(node.querySelectorAll('input[type="text"], input[type="number"], textarea'));

        if (radios.length > 0) {
          const options = radios.map((r) => {
            const label = r.closest('label') || (r.id ? document.querySelector(`label[for="${CSS.escape(r.id)}"]`) : null);
            return {
              text: label ? label.innerText.trim() : r.value,
              selector: r.id ? `#${CSS.escape(r.id)}` : `input[name="${r.name}"][value="${r.value}"]`,
              type: r.type
            };
          });
          results.push({
            id: results.length + 1,
            type: 'choice',
            question: questionText,
            options: options.map((o) => o.text),
            rawOptions: options
          });
        } else if (selects.length > 0) {
          const sel = selects[0];
          const selector = sel.id ? `#${CSS.escape(sel.id)}` : (sel.name ? `select[name="${sel.name}"]` : null);
          if (selector) {
            const options = Array.from(sel.options).map((o) => o.text.trim()).filter(Boolean);
            results.push({ id: results.length + 1, type: 'select', question: questionText, options, selector });
          }
        } else if (textInputs.length > 0) {
          const input = textInputs[0];
          const selector = input.id ? `#${CSS.escape(input.id)}` : (input.name ? `[name="${input.name}"]` : null);
          if (selector) {
            results.push({ id: results.length + 1, type: 'text', question: questionText, options: [], selector });
          }
        }
      });

      return results;
    });
  }

  async fillAnswers(plan) {
    if (!this.page) throw new Error('Chưa kết nối website.');
    this.undoStack = [];
    let filledCount = 0;

    for (const item of plan) {
      if (!item.result?.answer) continue;
      const ans = String(item.result.answer).trim();

      if (item.questionObj.type === 'text' && item.questionObj.selector) {
        const prevVal = await this.page.inputValue(item.questionObj.selector).catch(() => '');
        await this.page.fill(item.questionObj.selector, ans);
        this.undoStack.push({ type: 'text', selector: item.questionObj.selector, prevVal });
        filledCount++;
      } else if (item.questionObj.type === 'select' && item.questionObj.selector) {
        const prevVal = await this.page.inputValue(item.questionObj.selector).catch(() => '');
        await this.page.selectOption(item.questionObj.selector, { label: ans }).catch(async () => {
          await this.page.selectOption(item.questionObj.selector, ans).catch(() => {});
        });
        this.undoStack.push({ type: 'select', selector: item.questionObj.selector, prevVal });
        filledCount++;
      } else if (item.questionObj.type === 'choice') {
        const target = item.questionObj.rawOptions.find(
          (o) =>
            o.text.toLowerCase().includes(ans.toLowerCase()) ||
            ans.toLowerCase().includes(o.text.toLowerCase())
        );
        if (target?.selector) {
          await this.page.check(target.selector);
          this.undoStack.push({ type: 'choice', selector: target.selector });
          filledCount++;
        }
      }
    }

    // TUYỆT ĐỐI KHÔNG BAO GIỜ NHẤN SUBMIT / NỘP BÀI / FINALIZE / CONFIRM
    return filledCount;
  }

  async undoLastFill() {
    if (!this.page || this.undoStack.length === 0) return 0;
    let undone = 0;
    for (const action of this.undoStack) {
      if (action.type === 'text') {
        await this.page.fill(action.selector, action.prevVal);
        undone++;
      } else if (action.type === 'select') {
        await this.page.selectOption(action.selector, action.prevVal).catch(() => {});
        undone++;
      } else if (action.type === 'choice') {
        await this.page.uncheck(action.selector).catch(() => {});
        undone++;
      }
    }
    this.undoStack = [];
    return undone;
  }

  async close() {
    if (this.context) {
      await this.context.close().catch(() => {});
      this.context = null;
      this.page = null;
      this.currentUrl = '';
    }
  }
}
