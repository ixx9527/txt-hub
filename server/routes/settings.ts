import { Router, Request, Response } from 'express';
import { getDb } from '../db.js';
import { authMiddleware } from '../middleware/auth.js';

const router = Router();

router.use(authMiddleware);

router.get('/reader-settings', (req: Request, res: Response) => {
  try {
    const db = getDb();
    const userId = req.user!.userId;

    const rows = db.prepare(
      `SELECT setting_key, setting_value, updated_at
       FROM user_settings WHERE user_id = ?`,
    ).all(userId) as any[];

    const settings: Record<string, { value: string | null; updated_at: string }> = {};
    for (const row of rows) {
      settings[row.setting_key] = {
        value: row.setting_value,
        updated_at: row.updated_at,
      };
    }

    res.json({ settings });
  } catch (err) {
    console.error('Get reader settings error:', err);
    res.status(500).json({ error: '获取阅读设置失败' });
  }
});

router.put('/reader-settings', (req: Request, res: Response) => {
  try {
    const db = getDb();
    const userId = req.user!.userId;
    const { settings } = req.body as {
      settings?: Record<string, string>;
    };

    if (!settings || typeof settings !== 'object') {
      res.status(400).json({ error: '缺少 settings 对象' });
      return;
    }

    const upsert = db.prepare(
      `INSERT INTO user_settings (user_id, setting_key, setting_value, updated_at)
       VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(user_id, setting_key) DO UPDATE SET
         setting_value = excluded.setting_value,
         updated_at = datetime('now')`,
    );

    for (const [key, value] of Object.entries(settings)) {
      upsert.run(userId, key, value);
    }

    res.json({ success: true });
  } catch (err) {
    console.error('Update reader settings error:', err);
    res.status(500).json({ error: '更新阅读设置失败' });
  }
});

export default router;
