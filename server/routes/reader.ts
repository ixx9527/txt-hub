import { Router, Request, Response } from 'express';
import { getDb } from '../db.js';
import { authMiddleware } from '../middleware/auth.js';

const router = Router();

function verifyBookOwnership(req: Request, res: Response, next: () => void): void {
  const db = getDb();
  const bookId = parseInt(req.params.bookId);
  const row = db.prepare(`SELECT upload_user_id FROM books WHERE id = ?`).get(bookId) as any;
  if (!row || row.upload_user_id !== req.user!.userId) {
    res.status(403).json({ error: '无权访问该书籍' });
    return;
  }
  next();
}

// Bookmarks
router.get('/:bookId/bookmarks', authMiddleware, (req: Request, res: Response) => {
  try {
    const db = getDb();
    const bookId = parseInt(req.params.bookId);
    const userId = req.user!.userId;

    const rows = db.prepare(
      `SELECT id, chapter_id, cfi, note, created_at FROM bookmarks
       WHERE user_id = ? AND book_id = ? ORDER BY created_at DESC`,
    ).all(userId, bookId) as any[];

    const bookmarks = rows.map((row) => ({
      id: row.id, chapter_id: row.chapter_id, cfi: row.cfi, note: row.note, created_at: row.created_at,
    }));

    res.json({ bookmarks });
  } catch (err) {
    res.status(500).json({ error: '获取书签失败' });
  }
});

router.post('/:bookId/bookmarks', authMiddleware, (req: Request, res: Response) => {
  try {
    const db = getDb();
    const bookId = parseInt(req.params.bookId);
    const userId = req.user!.userId;
    const { chapter_id, cfi, note } = req.body as { chapter_id?: string; cfi?: string; note?: string };

    db.prepare(
      `INSERT INTO bookmarks (user_id, book_id, chapter_id, cfi, note) VALUES (?, ?, ?, ?, ?)`,
    ).run(userId, bookId, chapter_id || null, cfi || null, note || null);

    res.status(201).json({ success: true });
  } catch (err) {
    res.status(500).json({ error: '创建书签失败' });
  }
});

router.delete('/:bookId/bookmarks/:id', authMiddleware, (req: Request, res: Response) => {
  try {
    const db = getDb();
    const id = parseInt(req.params.id);
    const userId = req.user!.userId;

    db.prepare(`DELETE FROM bookmarks WHERE id = ? AND user_id = ?`).run(id, userId);

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: '删除书签失败' });
  }
});

// Highlights
router.get('/:bookId/highlights', authMiddleware, (req: Request, res: Response) => {
  try {
    const db = getDb();
    const bookId = parseInt(req.params.bookId);
    const userId = req.user!.userId;

    const rows = db.prepare(
      `SELECT id, chapter_id, cfi, text, color, note, created_at FROM highlights
       WHERE user_id = ? AND book_id = ? ORDER BY created_at DESC`,
    ).all(userId, bookId) as any[];

    const highlights = rows.map((row) => ({
      id: row.id, chapter_id: row.chapter_id, cfi: row.cfi, text: row.text,
      color: row.color, note: row.note, created_at: row.created_at,
    }));

    res.json({ highlights });
  } catch (err) {
    res.status(500).json({ error: '获取高亮失败' });
  }
});

router.post('/:bookId/highlights', authMiddleware, (req: Request, res: Response) => {
  try {
    const db = getDb();
    const bookId = parseInt(req.params.bookId);
    const userId = req.user!.userId;
    const { chapter_id, cfi, text, color, note } = req.body as {
      chapter_id?: string; cfi?: string; text?: string; color?: string; note?: string;
    };

    db.prepare(
      `INSERT INTO highlights (user_id, book_id, chapter_id, cfi, text, color, note)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(userId, bookId, chapter_id || null, cfi || null, text || null, color || 'yellow', note || null);

    res.status(201).json({ success: true });
  } catch (err) {
    res.status(500).json({ error: '创建高亮失败' });
  }
});

router.delete('/:bookId/highlights/:id', authMiddleware, (req: Request, res: Response) => {
  try {
    const db = getDb();
    const id = parseInt(req.params.id);
    const userId = req.user!.userId;

    db.prepare(`DELETE FROM highlights WHERE id = ? AND user_id = ?`).run(id, userId);

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: '删除高亮失败' });
  }
});

// Chapter content for reader
router.get('/:bookId/chapters/:chapterId', authMiddleware, verifyBookOwnership, (req: Request, res: Response) => {
  try {
    const db = getDb();
    const bookId = parseInt(req.params.bookId);
    const chapterId = req.params.chapterId;

    const row = db.prepare(
      `SELECT chapter_id, title, content FROM chapters WHERE book_id = ? AND chapter_id = ?`,
    ).get(bookId, chapterId) as any;

    if (!row) {
      res.status(404).json({ error: '章节不存在' });
      return;
    }

    const title = row.title as string;
    let content = row.content as string;

    let stripped = content.trimStart();
    while (stripped.startsWith(title)) {
      stripped = stripped.slice(title.length).trimStart();
    }
    content = stripped;

    res.json({ id: row.chapter_id, title, content });
  } catch (err) {
    res.status(500).json({ error: '获取章节失败' });
  }
});

// Book internal search
router.get('/:bookId/search', authMiddleware, verifyBookOwnership, (req: Request, res: Response) => {
  try {
    const db = getDb();
    const bookId = parseInt(req.params.bookId);
    const q = req.query.q as string;

    if (!q || q.length < 1) {
      res.json({ results: [] });
      return;
    }

    const pattern = `%${q}%`;
    const rows = db.prepare(
      `SELECT chapter_id, title,
              SUBSTR(content, MAX(1, INSTR(LOWER(content), LOWER(?)) - 40), 120) as snippet
       FROM chapters
       WHERE book_id = ? AND (title LIKE ? OR content LIKE ?)
       LIMIT 50`,
    ).all(q, bookId, pattern, pattern) as any[];

    const results = rows.map((row) => ({
      chapter_id: row.chapter_id, chapter_title: row.title, snippet: row.snippet,
    }));

    res.json({ results });
  } catch (err) {
    res.status(500).json({ error: '搜索失败' });
  }
});

export default router;
