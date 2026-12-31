import { Router, Request, Response } from 'express';
import { getDb } from '../db.js';
import { authMiddleware } from '../middleware/auth.js';

const router = Router();

router.use(authMiddleware);

router.post('/batch', (req: Request, res: Response) => {
  try {
    const db = getDb();
    const userId = req.user!.userId;
    const { sessions } = req.body as {
      sessions?: Array<{
        id: string;
        book_id: number;
        started_at: string;
        ended_at?: string;
        duration_seconds?: number;
      }>;
    };

    if (!sessions || !Array.isArray(sessions) || sessions.length === 0) {
      res.status(400).json({ error: '缺少 sessions 数组' });
      return;
    }

    let inserted = 0;
    let skipped = 0;

    const checkStmt = db.prepare(
      `SELECT id FROM reading_sessions WHERE id = ? AND user_id = ?`,
    );
    const insertStmt = db.prepare(
      `INSERT INTO reading_sessions (id, user_id, book_id, started_at, ended_at, duration_seconds)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );

    for (const s of sessions) {
      if (!s.id || !s.book_id || !s.started_at) {
        skipped++;
        continue;
      }

      const existing = checkStmt.get(s.id, userId);
      if (existing) {
        skipped++;
        continue;
      }

      insertStmt.run(s.id, userId, s.book_id, s.started_at, s.ended_at ?? null, s.duration_seconds ?? null);
      inserted++;
    }

    res.json({ success: true, inserted, skipped });
  } catch (err) {
    console.error('Batch reading sessions error:', err);
    res.status(500).json({ error: '批量写入阅读会话失败' });
  }
});

router.get('/', (req: Request, res: Response) => {
  try {
    const db = getDb();
    const userId = req.user!.userId;
    const updatedAfter = req.query.updated_after as string;

    let query: string;
    let params: (string | number)[];

    if (updatedAfter) {
      query = `SELECT id, book_id, started_at, ended_at, duration_seconds, created_at
               FROM reading_sessions
               WHERE user_id = ? AND created_at > ?
               ORDER BY created_at ASC
               LIMIT 500`;
      params = [userId, updatedAfter];
    } else {
      query = `SELECT id, book_id, started_at, ended_at, duration_seconds, created_at
               FROM reading_sessions
               WHERE user_id = ?
               ORDER BY created_at ASC
               LIMIT 500`;
      params = [userId];
    }

    const rows = db.prepare(query).all(...params) as any[];
    const sessions = rows.map((row) => ({
      id: row.id,
      book_id: row.book_id,
      started_at: row.started_at,
      ended_at: row.ended_at,
      duration_seconds: row.duration_seconds,
      created_at: row.created_at,
    }));

    res.json({ sessions });
  } catch (err) {
    console.error('Get reading sessions error:', err);
    res.status(500).json({ error: '获取阅读会话失败' });
  }
});

export default router;
