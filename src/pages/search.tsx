import { useState, useEffect } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { api } from '../hooks/use-api';
import { useAuth } from '../hooks/use-auth';

interface SearchResult {
  book_id: number;
  chapter_id: string;
  chapter_title: string;
  snippet: string;
}

interface BookMatch {
  id: number;
  title: string;
  author: string;
  has_cover?: boolean;
}

export function SearchPage() {
  const [searchParams] = useSearchParams();
  const q = searchParams.get('q') || '';
  const [bookResults, setBookResults] = useState<BookMatch[]>([]);
  const [contentResults, setContentResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const { token } = useAuth();

  useEffect(() => {
    if (!q) return;
    setLoading(true);

    api<{ books: BookMatch[] }>(`/books?q=${encodeURIComponent(q)}&limit=10`, { token })
      .then((d) => setBookResults(d.books))
      .catch(() => {});

    api<{ results: SearchResult[] }>(`/books/search?q=${encodeURIComponent(q)}`, { token })
      .then((d) => setContentResults(d.results))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [q]);

  return (
    <div className="max-w-3xl mx-auto px-6 py-6">
      <h2 className="text-lg font-bold mb-4 text-primary">
        搜索结果: <span className="text-accent">"{q}"</span>
      </h2>

      {loading ? (
        <div className="text-center text-secondary py-10">搜索中...</div>
      ) : (
        <>
          {bookResults.length > 0 && (
            <div className="mb-8">
              <h3 className="text-sm font-semibold text-secondary mb-3 tracking-wide">
                书籍 ({bookResults.length})
              </h3>
              <div className="space-y-2">
                {bookResults.map((book) => (
                  <Link key={book.id} to={`/book/${book.id}`}
                    className="flex items-center gap-3 p-3 bg-surface border border-border rounded-lg hover:border-border-light transition-colors">
                    <div className="w-10 h-14 bg-raised rounded overflow-hidden shrink-0">
                      {book.has_cover && (
                        <img src={`/api/books/${book.id}/cover`} alt="" className="w-full h-full object-cover" />
                      )}
                    </div>
                    <div>
                      <p className="font-medium text-sm text-primary">{book.title}</p>
                      <p className="text-xs text-secondary">{book.author}</p>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {contentResults.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-secondary mb-3 tracking-wide">
                内容匹配 ({contentResults.length})
              </h3>
              <div className="space-y-3">
                {contentResults.map((r, i) => (
                  <Link key={i} to={`/book/${r.book_id}/read?chapter=${r.chapter_id}`}
                    className="block p-3 bg-surface border border-border rounded-lg hover:border-border-light transition-colors">
                    <p className="text-sm font-medium text-accent mb-1">{r.chapter_title}</p>
                    <p className="text-xs text-secondary line-clamp-2" dangerouslySetInnerHTML={{ __html: r.snippet || '' }} />
                    <p className="text-xs text-secondary/60 mt-1">书籍 #{r.book_id}</p>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {bookResults.length === 0 && contentResults.length === 0 && (
            <div className="text-center text-secondary py-10">未找到相关结果</div>
          )}
        </>
      )}
    </div>
  );
}
