export class AnswerEngine {
  constructor(db) {
    this.db = db;
  }

  getSetting(key, fallback) {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    return row ? row.value : fallback;
  }

  tokenize(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFC')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 1);
  }

  jaccardSimilarity(a, b) {
    const setA = new Set(this.tokenize(a));
    const setB = new Set(this.tokenize(b));
    if (setA.size === 0 || setB.size === 0) return 0;
    let intersection = 0;
    for (const token of setA) if (setB.has(token)) intersection++;
    return intersection / (setA.size + setB.size - intersection);
  }

  searchAnswerBank(question, profile = 'default') {
    const threshold = Number(this.getSetting('confidence_threshold', '65')) / 100;
    const rows = this.db.prepare(`
      SELECT ab.question, ab.answer, d.filename
      FROM answer_bank ab
      JOIN documents d ON ab.document_id = d.id
      WHERE ab.profile = ?
    `).all(profile);

    let best = null;
    for (const row of rows) {
      const score = this.jaccardSimilarity(question, row.question);
      if (!best || score > best.score) best = { ...row, score };
    }

    if (best && best.score >= threshold) {
      return {
        answer: best.answer,
        confidence: Math.round(best.score * 100),
        source: `Answer Bank (${best.filename})`,
        explanation: `Khớp câu hỏi trong kho đáp án: "${best.question}"`
      };
    }
    return null;
  }

  searchKnowledgeBase(question, profile = 'default', topK = 3) {
    const chunks = this.db.prepare(`
      SELECT kc.content, d.filename
      FROM knowledge_chunks kc
      JOIN documents d ON kc.document_id = d.id
      WHERE kc.profile = ?
    `).all(profile);

    return chunks
      .map((c) => ({ ...c, score: this.jaccardSimilarity(question, c.content) }))
      .filter((c) => c.score > 0.08)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }

  async callAI(question, options = [], contextChunks = []) {
    const apiKey = process.env.AI_API_KEY;
    const baseUrl = (process.env.AI_API_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
    const model = process.env.AI_MODEL || 'gpt-4o-mini';

    if (!apiKey || apiKey === 'your_api_key_here') {
      return {
        answer: null,
        confidence: 0,
        source: 'Offline Mode',
        explanation: 'Chưa cấu hình AI_API_KEY trong file .env và không tìm thấy kết quả đủ tin cậy trong dữ liệu local.'
      };
    }

    const contextText = contextChunks.length
      ? `Tài liệu tham khảo từ Knowledge Base:\n${contextChunks.map((c, i) => `[${i + 1} - ${c.filename}]: ${c.content}`).join('\n')}`
      : 'Không có tài liệu nội bộ liên quan.';

    const prompt = `Bạn là AutoPilot AI. Phân tích câu hỏi sau và trả về DUY NHẤT một JSON hợp lệ (không bọc markdown) với cấu trúc:
{"answer": "đáp án chính xác nhất", "confidence": 0-100, "explanation": "giải thích ngắn gọn có căn cứ, nêu rõ điểm chưa chắc chắn nếu có"}

${contextText}

Câu hỏi: ${question}
${options.length ? `Các lựa chọn:\n${options.map((o) => `- ${o}`).join('\n')}` : ''}`;

    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [{ role: 'user', content: prompt }]
      })
    });

    if (!res.ok) throw new Error(`AI API lỗi HTTP ${res.status}`);
    const data = await res.json();
    const raw = data.choices[0].message.content.trim().replace(/^```json\s*|```$/g, '');
    const parsed = JSON.parse(raw);

    return {
      answer: parsed.answer,
      confidence: Number(parsed.confidence) || 70,
      source: contextChunks.length ? `Knowledge Base RAG (${contextChunks[0].filename})` : `AI Solver (${model})`,
      explanation: parsed.explanation || 'Phân tích bởi AI.'
    };
  }

  async solve(questionObj, profile = 'default', currentUrl = '') {
    // 1. Answer Bank
    const fromBank = this.searchAnswerBank(questionObj.question, profile);
    if (fromBank) {
      this.saveHistory(currentUrl, questionObj.question, fromBank);
      return fromBank;
    }

    // 2. Knowledge Base (RAG)
    const chunks = this.searchKnowledgeBase(questionObj.question, profile);

    // 3. AI Solver (nếu có RAG context hoặc ALLOW_AI_SOLVER bật)
    const allowAI = this.getSetting('allow_ai_solver', 'true') === 'true';
    if (chunks.length > 0 || allowAI) {
      const aiResult = await this.callAI(questionObj.question, questionObj.options, chunks);
      if (aiResult.answer) this.saveHistory(currentUrl, questionObj.question, aiResult);
      return aiResult;
    }

    return {
      answer: null,
      confidence: 0,
      source: 'None',
      explanation: 'Không đủ dữ liệu căn cứ trong tài liệu và AI Solver đang tắt.'
    };
  }

  saveHistory(url, question, result) {
    this.db.prepare(
      'INSERT INTO history (url, question, suggested_answer, source, confidence, explanation) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(url, question, result.answer, result.source, result.confidence, result.explanation);
  }
}
