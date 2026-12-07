import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import pdf from 'pdf-parse';
import mammoth from 'mammoth';
import xlsx from 'xlsx';
import { parse as parseCsv } from 'csv-parse/sync';
import Tesseract from 'tesseract.js';

export class DocumentEngine {
  constructor(db) {
    this.db = db;
  }

  hashQuestion(text) {
    const normalized = text.toLowerCase().normalize('NFC').replace(/\s+/g, ' ').trim();
    return crypto.createHash('sha256').update(normalized).digest('hex');
  }

  async ingestPath(targetPath, category = 'knowledge_base', profile = 'default') {
    const absPath = path.resolve(targetPath);
    if (!fs.existsSync(absPath)) throw new Error(`Không tìm thấy đường dẫn: ${absPath}`);

    const stat = fs.statSync(absPath);
    if (stat.isDirectory()) {
      const files = fs.readdirSync(absPath)
        .map((f) => path.join(absPath, f))
        .filter((f) => fs.statSync(f).isFile());
      let totalItems = 0;
      let processedFiles = 0;
      let duplicatesSkipped = 0;
      for (const file of files) {
        try {
          const res = await this.ingestFile(file, category, profile);
          totalItems += res.count;
          duplicatesSkipped += res.duplicatesSkipped || 0;
          processedFiles++;
        } catch {
          // Bỏ qua file không hỗ trợ trong thư mục batch
        }
      }
      return { processedFiles, count: totalItems, duplicatesSkipped, type: 'BATCH' };
    }

    return await this.ingestFile(absPath, category, profile);
  }

  async ingestFile(sourcePath, category = 'knowledge_base', profile = 'default') {
    const absPath = path.resolve(sourcePath);
    if (!fs.existsSync(absPath)) throw new Error(`Không tìm thấy file: ${absPath}`);

    const ext = path.extname(absPath).toLowerCase();
    const filename = path.basename(absPath);
    const destDir = path.resolve('data/documents');
    if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });
    const destPath = path.join(destDir, `${Date.now()}_${filename}`);
    fs.copyFileSync(absPath, destPath);

    const { lastInsertRowid: docId } = this.db.prepare(
      'INSERT INTO documents (filename, category, profile, filepath) VALUES (?, ?, ?, ?)'
    ).run(filename, category, profile, destPath);

    if (category === 'answer_bank') {
      const qaPairs = await this.extractQAPairs(destPath, ext);
      const checkDup = this.db.prepare('SELECT id FROM answer_bank WHERE question_hash = ? AND profile = ?');
      const insertQA = this.db.prepare(
        'INSERT INTO answer_bank (document_id, question, question_hash, answer, keywords, profile) VALUES (?, ?, ?, ?, ?, ?)'
      );

      let inserted = 0;
      let duplicatesSkipped = 0;

      const insertMany = this.db.transaction((items) => {
        for (const item of items) {
          const qHash = this.hashQuestion(item.question);
          if (checkDup.get(qHash, profile)) {
            duplicatesSkipped++;
            continue;
          }
          insertQA.run(docId, item.question.trim(), qHash, String(item.answer).trim(), item.keywords || '', profile);
          inserted++;
        }
      });

      insertMany(qaPairs);
      return { docId, count: inserted, duplicatesSkipped, type: 'QA_PAIRS' };
    } else {
      const rawText = await this.extractRawText(destPath, ext);
      const chunks = this.chunkText(rawText, 800, 120);
      const insertChunk = this.db.prepare(
        'INSERT INTO knowledge_chunks (document_id, content, profile) VALUES (?, ?, ?)'
      );
      const insertMany = this.db.transaction((items) => {
        for (const chunk of items) insertChunk.run(docId, chunk, profile);
      });
      insertMany(chunks);
      return { docId, count: chunks.length, duplicatesSkipped: 0, type: 'CHUNKS' };
    }
  }

  async extractRawText(filePath, ext) {
    if (ext === '.txt' || ext === '.md') return fs.readFileSync(filePath, 'utf8');
    if (ext === '.pdf') {
      const data = await pdf(fs.readFileSync(filePath));
      return data.text;
    }
    if (ext === '.docx') {
      const res = await mammoth.extractRawText({ path: filePath });
      return res.value;
    }
    if (ext === '.json') return JSON.stringify(JSON.parse(fs.readFileSync(filePath, 'utf8')), null, 2);
    throw new Error(`Định dạng chưa hỗ trợ cho Knowledge Base: ${ext}`);
  }

  async extractQAPairs(filePath, ext) {
    if (ext === '.json') {
      const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return Array.isArray(data) ? data.filter((x) => x.question && x.answer) : [];
    }
    if (ext === '.csv') {
      const records = parseCsv(fs.readFileSync(filePath, 'utf8'), { columns: true, skip_empty_lines: true });
      return records
        .map((r) => ({
          question: r.question || r.Question || r.cau_hoi || '',
          answer: r.answer || r.Answer || r.dap_an || '',
          keywords: r.keywords || ''
        }))
        .filter((x) => x.question && x.answer);
    }
    if (ext === '.xlsx') {
      const wb = xlsx.readFile(filePath);
      const rows = xlsx.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
      return rows
        .map((r) => ({
          question: r.question || r.Question || r.cau_hoi || '',
          answer: r.answer || r.Answer || r.dap_an || '',
          keywords: r.keywords || ''
        }))
        .filter((x) => x.question && x.answer);
    }

    const text = await this.extractRawText(filePath, ext);
    const pairs = [];
    const regex = /(?:Q|Câu\s*\d*)\s*[:.]\s*([\s\S]+?)\n\s*(?:A|Đáp án)\s*[:.]\s*([^\n]+)/gi;
    let match;
    while ((match = regex.exec(text)) !== null) {
      pairs.push({ question: match[1].trim(), answer: match[2].trim() });
    }
    return pairs;
  }

  chunkText(text, size = 800, overlap = 120) {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    const chunks = [];
    for (let i = 0; i < clean.length; i += size - overlap) {
      chunks.push(clean.slice(i, i + size));
      if (i + size >= clean.length) break;
    }
    return chunks;
  }

  async extractTextFromImage(imagePath, lang = process.env.OCR_LANG || 'vie+eng') {
    const absPath = path.resolve(imagePath);
    if (!fs.existsSync(absPath)) throw new Error(`Không tìm thấy ảnh: ${absPath}`);
    const result = await Tesseract.recognize(absPath, lang);
    return result.data.text.trim();
  }
}
