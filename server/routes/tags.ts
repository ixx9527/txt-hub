import { Router, Request, Response } from 'express';
import { getDb } from '../db.js';
import { authMiddleware, adminMiddleware } from '../middleware/auth.js';

const router = Router();

router.get('/', (_req: Request, res: Response) => {
  try {
    const db = getDb();
    const rows = db.prepare(
      `SELECT t.id, t.name, COUNT(bt.book_id) as book_count
       FROM tags t LEFT JOIN book_tags bt ON t.id = bt.tag_id
       GROUP BY t.id ORDER BY book_count DESC, t.name`,
    ).all() as any[];

    const tags = rows.map((row) => ({
      id: row.id, name: row.name, book_count: row.book_count,
    }));

    res.json({ tags });
  } catch (err) {
    console.error('List tags error:', err);
    res.status(500).json({ error: '获取标签失败' });
  }
});

router.post('/', authMiddleware, (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { name } = req.body as { name?: string };

    if (!name || name.length < 1 || name.length > 30) {
      res.status(400).json({ error: '标签名 1-30 个字符' });
      return;
    }

    const existing = db.prepare(`SELECT id FROM tags WHERE name = ?`).get(name) as any;
    if (existing) {
      res.json({ id: existing.id, name });
      return;
    }

    const info = db.prepare(`INSERT INTO tags (name) VALUES (?)`).run(name);

    res.status(201).json({ id: info.lastInsertRowid, name });
  } catch (err) {
    console.error('Create tag error:', err);
    res.status(500).json({ error: '创建标签失败' });
  }
});

router.delete('/:id', authMiddleware, adminMiddleware, (req: Request, res: Response) => {
  try {
    const db = getDb();
    const id = parseInt(req.params.id);

    db.prepare(`DELETE FROM book_tags WHERE tag_id = ?`).run(id);
    db.prepare(`DELETE FROM tags WHERE id = ?`).run(id);

    res.json({ success: true });
  } catch (err) {
    console.error('Delete tag error:', err);
    res.status(500).json({ error: '删除标签失败' });
  }
});

router.post('/:id/books', authMiddleware, (req: Request, res: Response) => {
  try {
    const db = getDb();
    const tagId = parseInt(req.params.id);
    const { book_id } = req.body as { book_id?: number };
    if (!book_id) {
      res.status(400).json({ error: '缺少 book_id' });
      return;
    }

    db.prepare(`INSERT OR IGNORE INTO book_tags (book_id, tag_id) VALUES (?, ?)`).run(book_id, tagId);

    res.json({ success: true });
  } catch (err) {
    console.error('Tag book error:', err);
    res.status(500).json({ error: '添加标签失败' });
  }
});

router.delete('/:id/books/:bookId', authMiddleware, (req: Request, res: Response) => {
  try {
    const db = getDb();
    const tagId = parseInt(req.params.id);
    const bookId = parseInt(req.params.bookId);

    db.prepare(`DELETE FROM book_tags WHERE tag_id = ? AND book_id = ?`).run(tagId, bookId);

    res.json({ success: true });
  } catch (err) {
    console.error('Untag book error:', err);
    res.status(500).json({ error: '移除标签失败' });
  }
});

export default router;
