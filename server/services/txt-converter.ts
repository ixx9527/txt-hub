import { getDb } from '../db.js';

export function epubToTxt(bookId: number): string {
  const db = getDb();

  const book = db.prepare(`SELECT title, author FROM books WHERE id = ?`).get(bookId) as any;
  if (!book) {
    throw new Error('书籍不存在');
  }

  const chapters = db.prepare(
    `SELECT title, content FROM chapters WHERE book_id = ? ORDER BY sort_order`,
  ).all(bookId) as any[];

  if (chapters.length === 0) {
    throw new Error('书籍无章节内容');
  }

  const lines: string[] = [];
  lines.push(`《${book.title}》`);
  lines.push(`作者：${book.author}`);
  lines.push('');
  lines.push('='.repeat(40));
  lines.push('');

  for (const ch of chapters) {
    lines.push('');
    lines.push(ch.title);
    lines.push('-'.repeat(30));
    lines.push('');
    if (ch.content) {
      lines.push(ch.content);
    }
    lines.push('');
  }

  return lines.join('\n');
}
