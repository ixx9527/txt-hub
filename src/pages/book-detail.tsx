import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { api } from '../hooks/use-api';
import { useAuth } from '../hooks/use-auth';
import { BookIcon } from '../components/icons';
import { useDialog } from '../components/dialog';
import { MetaEditorDialog } from '../components/meta-editor-dialog';

interface BookDetail {
  id: number;
  title: string;
  author: string;
  publisher: string | null;
  description: string | null;
  language: string;
  isbn: string | null;
  file_format: string;
  file_size: number;
  created_at: string;
  can_edit: boolean;
  categories: { id: number; name: string }[];
  tags: { id: number; name: string }[];
  chapters: { id: string; title: string; sort_order: number; level: number }[];
}

export function BookDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [book, setBook] = useState<BookDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [editData, setEditData] = useState({ title: '', author: '', publisher: '', description: '', language: '', isbn: '' });
  const [showMeta, setShowMeta] = useState(false);
  const { token } = useAuth();
  const navigate = useNavigate();
  const dialog = useDialog();

  const fetchBook = useCallback(() => {
    api<BookDetail>(`/books/${id}`, { token })
      .then(setBook)
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [id, token]);

  const handleDownload = async (format: string) => {
    if (!token || !book) return;
    try {
      const resp = await fetch(`/api/books/${book.id}/download?format=${format}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!resp.ok) throw new Error('下载失败');
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${book.title}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      await dialog.alert({ message: '下载失败', type: 'error' });
    }
  };

  useEffect(() => { fetchBook(); }, [fetchBook]);

  const handleDelete = async () => {
    if (!token || !book) return;
    const confirmed = await dialog.confirm({ title: '删除书籍', message: `确定要删除《${book.title}》吗？此操作不可恢复。`, type: 'warning', confirmText: '删除' });
    if (!confirmed) return;
    try {
      await api(`/books/${book.id}`, { method: 'DELETE', token });
      navigate('/');
    } catch (err) {
      await dialog.alert({ message: err instanceof Error ? err.message : '删除失败', type: 'error' });
    }
  };

  const handleSaveEdit = async () => {
    if (!token || !book) return;
    try {
      await api(`/books/${book.id}`, { method: 'PUT', body: editData, token });
      setBook({ ...book, ...editData });
      setEditing(false);
    } catch (err) {
      await dialog.alert({ message: err instanceof Error ? err.message : '保存失败', type: 'error' });
    }
  };

  if (loading) return <div className="text-center text-secondary py-20">加载中...</div>;
  if (!book) return <div className="text-center text-secondary py-20">书籍不存在</div>;

  const canEdit = book.can_edit;

  return (
    <div className="max-w-4xl mx-auto px-6 py-6">
      <div className="flex gap-8">
        <div className="w-48 shrink-0">
          <div className="aspect-[3/4] bg-raised rounded-lg overflow-hidden shadow-lg relative">
            <img
              src={`/api/books/${book.id}/cover`}
              alt={book.title}
              className="w-full h-full object-cover"
              onError={(e) => {
                const img = e.target as HTMLImageElement;
                img.style.display = 'none';
                const fallback = img.nextElementSibling as HTMLElement;
                if (fallback) fallback.style.display = 'flex';
              }}
            />
            <div className="w-full h-full items-center justify-center text-border-light absolute inset-0" style={{ display: 'none' }}>
              <BookIcon size={64} />
            </div>
          </div>
          {canEdit && (
            <button
              onClick={() => setShowMeta(true)}
              className="w-full mt-2 text-xs text-secondary hover:text-accent transition-colors py-1.5 border border-border rounded hover:border-border-light"
            >
              编辑信息 / AI 封面
            </button>
          )}
        </div>

        <div className="flex-1">
          {editing ? (
            <div className="space-y-3">
              <input
                value={editData.title}
                onChange={(e) => setEditData({ ...editData, title: e.target.value })}
                className="w-full bg-raised border border-border rounded px-3 py-2 text-lg font-bold text-primary focus:outline-none focus:border-accent"
                placeholder="书名"
              />
              <input
                value={editData.author}
                onChange={(e) => setEditData({ ...editData, author: e.target.value })}
                className="w-full bg-raised border border-border rounded px-3 py-2 text-sm text-primary focus:outline-none focus:border-accent"
                placeholder="作者"
              />
              <input
                value={editData.publisher}
                onChange={(e) => setEditData({ ...editData, publisher: e.target.value })}
                className="w-full bg-raised border border-border rounded px-3 py-2 text-sm text-primary focus:outline-none focus:border-accent"
                placeholder="出版社"
              />
              <textarea
                value={editData.description}
                onChange={(e) => setEditData({ ...editData, description: e.target.value })}
                className="w-full bg-raised border border-border rounded px-3 py-2 text-sm h-24 text-primary focus:outline-none focus:border-accent"
                placeholder="简介"
              />
              <div className="flex gap-2">
                <button onClick={handleSaveEdit} className="btn-primary">保存</button>
                <button onClick={() => setEditing(false)} className="btn-ghost">取消</button>
              </div>
            </div>
          ) : (
            <>
              <h1 className="text-2xl font-bold text-primary">{book.title}</h1>
              <p className="text-secondary mt-1">{book.author}</p>
              {book.publisher && <p className="text-sm text-secondary mt-1">{book.publisher}</p>}

              <div className="flex items-center gap-3 mt-4 flex-wrap">
                <Link
                  to={`/book/${book.id}/read`}
                  className="bg-accent text-bg px-6 py-2 rounded-lg text-sm font-medium hover:bg-accent-hover transition-colors"
                >
                  开始阅读
                </Link>
                <button
                  onClick={() => handleDownload(book.file_format)}
                  className="border border-border px-4 py-2 rounded-lg text-sm text-secondary hover:text-primary hover:border-border-light transition-colors"
                >
                  下载 {book.file_format.toUpperCase()}
                </button>
                {canEdit && (
                  <>
                    <button onClick={() => { setEditing(true); setEditData({ title: book.title, author: book.author, publisher: book.publisher || '', description: book.description || '', language: book.language, isbn: book.isbn || '' }); }} className="text-sm text-secondary hover:text-accent transition-colors">
                      编辑
                    </button>
                    <button onClick={handleDelete} className="text-sm text-danger hover:text-danger-hover transition-colors">
                      删除
                    </button>
                  </>
                )}
              </div>

              {book.description && (
                <p className="text-sm text-secondary mt-4 leading-relaxed">{book.description}</p>
              )}

              <div className="flex flex-wrap gap-2 mt-4">
                {book.categories.map((c) => (
                  <span key={c.id} className="text-xs bg-accent/10 text-accent px-2 py-1 rounded">{c.name}</span>
                ))}
                {book.tags.map((t) => (
                  <span key={t.id} className="text-xs bg-raised text-secondary px-2 py-1 rounded">#{t.name}</span>
                ))}
              </div>

              <div className="text-xs text-secondary mt-4 space-x-4">
                <span>格式: {book.file_format.toUpperCase()}</span>
                <span>大小: {(book.file_size / 1024 / 1024).toFixed(2)} MB</span>
                <span>语言: {book.language}</span>
                <span>上传于: {new Date(book.created_at).toLocaleDateString()}</span>
              </div>
            </>
          )}
        </div>
      </div>

      {book.chapters.length > 0 && (
        <div className="mt-8 border-t border-border pt-6">
          <h3 className="text-sm font-semibold text-secondary mb-3 tracking-wide">
            目录 ({book.chapters.length} 章)
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-1 gap-x-4">
            {book.chapters.map((ch) => (
              <Link
                key={ch.id}
                to={`/book/${book.id}/read?chapter=${ch.id}`}
                className={`text-sm py-1.5 px-2 rounded hover:bg-raised truncate block transition-colors ${
                  ch.level === 1 ? 'font-semibold text-primary sm:col-span-2' :
                  ch.level === 2 ? 'text-secondary pl-6' :
                  'text-secondary pl-6'
                } hover:text-accent`}
              >
                {ch.title}
              </Link>
            ))}
          </div>
        </div>
      )}

      <MetaEditorDialog
        open={showMeta}
        onClose={() => setShowMeta(false)}
        bookId={book.id}
        initialMeta={{
          title: book.title,
          author: book.author,
          publisher: book.publisher || undefined,
          description: book.description || undefined,
          language: book.language,
          isbn: book.isbn || undefined,
        }}
        onSaved={() => fetchBook()}
      />
    </div>
  );
}
