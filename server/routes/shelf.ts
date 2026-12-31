import { Router, Request, Response } from 'express';
import { getDb } from '../db.js';
import { authMiddleware } from '../middleware/auth.js';

const router = Router();

router.use(authMiddleware);

router.get('/', (req: Request, res: Response) => {
  try {
    const db = getDb();
    const userId = req.user!.userId;
    const status = req.query.status as string;

    let where = 'ub.user_id = ?';
    const params: (string | number)[] = [userId];

    if (status && ['reading', 'finished', 'want'].includes(status)) {
      where += ' AND ub.status = ?';
      params.push(status);
    }

    const rows = db.prepare(
      `SELECT b.id, b.title, b.author, b.cover_path, b.file_format,
              ub.status, ub.progress, ub.last_read_at, ub.created_at
       FROM user_books ub
       JOIN books b ON ub.book_id = b.id
       WHERE ${where}
       ORDER BY ub.last_read_at DESC, ub.created_at DESC`,
    ).all(...params) as any[];

    const books = rows.map((row) => ({
      id: row.id, title: row.title, author: row.author, cover_path: row.cover_path,
      file_format: row.file_format, status: row.status, progress: row.progress,
      last_read_at: row.last_read_at, added_at: row.created_at,
    }));

    res.json({ books });
  } catch (err) {
    console.error('Shelf list error:', err);
    res.status(500).json({ error: '获取书架失败' });
  }
});

router.post('/', (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { book_id } = req.body as { book_id?: number };
    if (!book_id) {
      res.status(400).json({ error: '缺少 book_id' });
      return;
    }

    const userId = req.user!.userId;

    const existing = db.prepare(
      `SELECT user_id FROM user_books WHERE user_id = ? AND book_id = ?`,
    ).all(userId, book_id);
    if (existing.length > 0) {
      res.status(409).json({ error: '已在书架中' });
      return;
    }

    db.prepare(
      `INSERT INTO user_books (user_id, book_id, status) VALUES (?, ?, 'want')`,
    ).run(userId, book_id);

    res.status(201).json({ success: true });
  } catch (err) {
    console.error('Add to shelf error:', err);
    res.status(500).json({ error: '加入书架失败' });
  }
});

router.get('/:bookId/progress', (req: Request, res: Response) => {
  try {
    const db = getDb();
    const bookId = parseInt(req.params.bookId);
    const userId = req.user!.userId;

    const row = db.prepare(
      `SELECT progress, locator, current_cfi, status, version, updated_at, last_chapter_id
       FROM user_books WHERE user_id = ? AND book_id = ?`,
    ).get(userId, bookId) as any;

    if (!row) {
      res.status(404).json({ error: '未找到阅读进度' });
      return;
    }

    res.json({
      progress: row.progress,
      locator: row.locator,
      current_cfi: row.current_cfi,
      status: row.status,
      version: row.version,
      updated_at: row.updated_at,
      last_chapter_id: row.last_chapter_id,
    });
  } catch (err) {
    console.error('Get progress error:', err);
    res.status(500).json({ error: '获取进度失败' });
  }
});

router.put('/:bookId/progress', (req: Request, res: Response) => {
  try {
    const db = getDb();
    const bookId = parseInt(req.params.bookId);
    const userId = req.user!.userId;
    const { progress, current_cfi, locator, status, last_chapter_id } = req.body as {
      progress?: number;
      current_cfi?: string;
      locator?: string;
      status?: string;
      last_chapter_id?: string;
    };

    const ifMatch = req.headers['if-match'];
    if (ifMatch !== undefined) {
      const expectedVersion = parseInt(ifMatch.replace(/"/g, ''));
      const current = db.prepare(
        `SELECT version FROM user_books WHERE user_id = ? AND book_id = ?`,
      ).get(userId, bookId) as { version: number } | undefined;

      const serverVersion = current?.version;

      if (serverVersion === undefined) {
        res.status(409).json({ error: '进度不存在', server_version: null });
        return;
      }
      if (serverVersion !== expectedVersion) {
        res.status(409).json({
          error: '版本冲突',
          server_version: serverVersion,
        });
        return;
      }
    }

    db.prepare(
      `INSERT INTO user_books (user_id, book_id, progress, status, last_chapter_id, locator, last_read_at, updated_at)
       VALUES (?, ?, COALESCE(?, 0), COALESCE(?, 'want'), ?, ?, datetime('now'), datetime('now'))
       ON CONFLICT(user_id, book_id) DO UPDATE SET
         progress = COALESCE(excluded.progress, user_books.progress),
         current_cfi = COALESCE(?, user_books.current_cfi),
         locator = COALESCE(?, user_books.locator),
         status = COALESCE(excluded.status, user_books.status),
         last_chapter_id = COALESCE(excluded.last_chapter_id, user_books.last_chapter_id),
         last_read_at = datetime('now'),
         updated_at = datetime('now'),
         version = user_books.version + 1`,
    ).run(
      userId, bookId, progress ?? null, status ?? null,
      last_chapter_id ?? null, locator ?? null,
      current_cfi ?? null, locator ?? null,
    );

    const updated = db.prepare(
      `SELECT version, updated_at FROM user_books WHERE user_id = ? AND book_id = ?`,
    ).get(userId, bookId) as { version: number; updated_at: string };

    res.json({ success: true, version: updated.version, updated_at: updated.updated_at });
  } catch (err) {
    console.error('Update progress error:', err);
    res.status(500).json({ error: '更新进度失败' });
  }
});

router.get('/:bookId/tts-progress', (req: Request, res: Response) => {
  try {
    const db = getDb();
    const bookId = parseInt(req.params.bookId);
    const userId = req.user!.userId;

    const row = db.prepare(
      `SELECT locator, updated_at FROM tts_progress WHERE user_id = ? AND book_id = ?`,
    ).get(userId, bookId) as any;

    if (!row) {
      res.status(404).json({ error: '未找到 TTS 进度' });
      return;
    }

    res.json({ locator: row.locator, updated_at: row.updated_at });
  } catch (err) {
    console.error('Get TTS progress error:', err);
    res.status(500).json({ error: '获取 TTS 进度失败' });
  }
});

router.put('/:bookId/tts-progress', (req: Request, res: Response) => {
  try {
    const db = getDb();
    const bookId = parseInt(req.params.bookId);
    const userId = req.user!.userId;
    const { locator } = req.body as { locator?: string };

    if (!locator) {
      res.status(400).json({ error: '缺少 locator' });
      return;
    }

    db.prepare(
      `INSERT INTO tts_progress (user_id, book_id, locator, updated_at)
       VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(user_id, book_id) DO UPDATE SET
         locator = excluded.locator,
         updated_at = datetime('now')`,
    ).run(userId, bookId, locator);

    res.json({ success: true });
  } catch (err) {
    console.error('Update TTS progress error:', err);
    res.status(500).json({ error: '更新 TTS 进度失败' });
  }
});

router.delete('/:bookId', (req: Request, res: Response) => {
  try {
    const db = getDb();
    const bookId = parseInt(req.params.bookId);
    const userId = req.user!.userId;

    db.prepare(
      `INSERT INTO deleted_books (user_id, book_id, delete_type) VALUES (?, ?, 'shelf')`,
    ).run(userId, bookId);

    db.prepare(`DELETE FROM user_books WHERE user_id = ? AND book_id = ?`).run(userId, bookId);

    res.json({ success: true });
  } catch (err) {
    console.error('Remove from shelf error:', err);
    res.status(500).json({ error: '移出书架失败' });
  }
});

export default router;
