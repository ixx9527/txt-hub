import { useState, useEffect, useCallback } from 'react';
import { CloseIcon } from './icons';
import { api } from '../hooks/use-api';
import { useAuth } from '../hooks/use-auth';

interface BookMeta {
  title: string;
  author: string;
  publisher?: string;
  description?: string;
  language?: string;
  isbn?: string;
}

interface CoverCandidate {
  id: number;
  url: string;
  blob: Blob;
  prompt: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  initialMeta?: BookMeta;
  bookId?: number;
  onSaved?: (meta: BookMeta) => void;
  onApply?: (meta: BookMeta, coverBlob: Blob | null) => void;
}

const PRESET_TAGS = ['水墨风', '赛博朋克', '极简主义', '复古', '科幻', '奇幻', '油画', '扁平插画', '中国风', '日系动漫'];

function sanitize(s: string): string {
  return s.replace(/[{}<>\\]/g, '').trim();
}

function buildPrompt(title: string, author: string, style?: string): string {
  const safeTitle = sanitize(title);
  const safeAuthor = sanitize(author);
  const styleHint = style ? `\n用户风格偏好：${sanitize(style)}` : '';
  return `你是一位专业书籍封面设计师。请为以下书籍设计一张封面：

书名：《${safeTitle}》
作者：${safeAuthor}${styleHint}

【排版规范——严格遵守】
1. 整体布局：竖版构图，画面铺满整个区域，不留白边。采用三段式纵向结构：
   - 上区（约25%）：书名区域，书名文字大号加粗，居中排列，字间距略宽，庄重醒目
   - 中区（约50%）：主视觉插图区域，根据书名意境绘制一幅主题插画，风格统一
   - 下区（约15%）：作者名区域，字号明显小于书名，居中排列，与书名形成清晰层级
   - 书名与作者名之间用一条细横线或留白分隔
2. 字体风格：书名使用粗体衬线字体（类似思源宋体/Noto Serif），笔画厚重有力；作者名使用无衬线字体（类似思源黑体/Noto Sans），简洁克制
3. 色彩体系：整体色调由1个主色+1个辅助色构成，背景使用纯色或极浅渐变（不超过2色），插图色彩与背景同色系但有明度对比，书名文字与背景形成强对比（深底白字或浅底深字），全书封面颜色不超过3种
4. 装饰元素：封面四周可有一圈极细的装饰线框，书名上方或下方可有一条短装饰线，整体装饰极简，不超过2处

【风格参考】
体系化丛书封面设计——版面结构严谨、字体层级分明、色彩克制统一、插画主题明确。每张封面看起来属于同一套丛书，具有强烈的系列感和辨识度，不同书目之间通过统一的版式框架和色彩规范形成视觉整体。

【品质要求】
纯平面封面设计，不要展示书本实物或样机效果，高质量印刷品质，画面精美有艺术感。`;
}

let nextId = 0;

export function MetaEditorDialog({ open, onClose, initialMeta, bookId, onSaved, onApply }: Props) {
  const { token } = useAuth();
  const [meta, setMeta] = useState<BookMeta>({ title: '', author: '佚名', language: 'zh-CN', ...initialMeta });
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [prompt, setPrompt] = useState('');
  const [promptEdited, setPromptEdited] = useState(false);
  const [candidates, setCandidates] = useState<CoverCandidate[]>([]);
  const [selectedCoverId, setSelectedCoverId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open && initialMeta) {
      setMeta({ title: initialMeta.title || '', author: initialMeta.author || '佚名', language: initialMeta.language || 'zh-CN', publisher: initialMeta.publisher, description: initialMeta.description, isbn: initialMeta.isbn });
      setCandidates([]);
      setSelectedCoverId(null);
      setSelectedTags([]);
      setPromptEdited(false);
      setError(null);
    }
  }, [open, initialMeta]);

  useEffect(() => {
    if (!promptEdited && meta.title) {
      const style = selectedTags.length > 0 ? selectedTags.join('，') : undefined;
      setPrompt(buildPrompt(meta.title, meta.author || '佚名', style));
    }
  }, [meta.title, meta.author, selectedTags, promptEdited]);

  const handleGenerate = useCallback(async () => {
    if (!meta.title || loading) return;
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch('/api/generate-cover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: meta.title,
          author: meta.author || '佚名',
          prompt: prompt || undefined,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || '生成失败');

      const binary = atob(data.image);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const blob = new Blob([bytes], { type: data.mimeType || 'image/png' });

      const id = ++nextId;
      const url = URL.createObjectURL(blob);
      const returnedPrompt = data.prompt || prompt;
      setCandidates((prev) => [...prev, { id, url, blob, prompt: returnedPrompt }]);
      setSelectedCoverId(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : '生成失败');
    } finally {
      setLoading(false);
    }
  }, [meta.title, meta.author, prompt, loading]);

  const handleSave = useCallback(async () => {
    if (!token) return;
    setSaving(true);
    setError(null);
    try {
      if (bookId) {
        await api(`/books/${bookId}`, {
          method: 'PUT',
          body: {
            title: meta.title,
            author: meta.author,
            publisher: meta.publisher || '',
            description: meta.description || '',
            language: meta.language || 'zh-CN',
            isbn: meta.isbn || '',
          },
          token,
        });

        const selectedCover = candidates.find((c) => c.id === selectedCoverId);
        if (selectedCover) {
          const buffer = await selectedCover.blob.arrayBuffer();
          const bytes = new Uint8Array(buffer);
          let binary = '';
          for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
          const base64 = btoa(binary);
          await api(`/books/${bookId}/cover`, {
            method: 'PUT',
            body: { image: base64 },
            token,
          });
        }

        onSaved?.(meta);
      } else {
        const selectedCover = candidates.find((c) => c.id === selectedCoverId);
        onApply?.(meta, selectedCover?.blob || null);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }, [token, bookId, meta, candidates, selectedCoverId, onSaved, onApply, onClose]);

  const handleRemoveCandidate = useCallback((id: number) => {
    setCandidates((prev) => {
      const c = prev.find((x) => x.id === id);
      if (c) URL.revokeObjectURL(c.url);
      const next = prev.filter((x) => x.id !== id);
      if (id === selectedCoverId) {
        setSelectedCoverId(next.length > 0 ? next[next.length - 1].id : null);
      }
      return next;
    });
  }, [selectedCoverId]);

  const handleResetPrompt = useCallback(() => {
    setPromptEdited(false);
  }, []);

  useEffect(() => {
    return () => { candidates.forEach((c) => URL.revokeObjectURL(c.url)); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;

  const selectedCover = candidates.find((c) => c.id === selectedCoverId);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-overlay/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-surface border border-border rounded-xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border sticky top-0 bg-surface z-10">
          <h2 className="text-lg font-bold text-primary">书籍信息</h2>
          <button onClick={onClose} className="text-secondary hover:text-primary transition-colors">
            <CloseIcon size={20} />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {error && (
            <div className="bg-danger/10 border border-danger/20 text-danger text-sm p-3 rounded">{error}</div>
          )}

          {/* Metadata fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-secondary/70 mb-1">书名 *</label>
              <input
                type="text"
                value={meta.title}
                onChange={(e) => setMeta({ ...meta, title: e.target.value })}
                className="w-full bg-raised border border-border rounded px-3 py-1.5 text-sm text-primary focus:outline-none focus:border-accent transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs text-secondary/70 mb-1">作者 *</label>
              <input
                type="text"
                value={meta.author}
                onChange={(e) => setMeta({ ...meta, author: e.target.value })}
                className="w-full bg-raised border border-border rounded px-3 py-1.5 text-sm text-primary focus:outline-none focus:border-accent transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs text-secondary/70 mb-1">出版社</label>
              <input
                type="text"
                value={meta.publisher || ''}
                onChange={(e) => setMeta({ ...meta, publisher: e.target.value })}
                className="w-full bg-raised border border-border rounded px-3 py-1.5 text-sm text-primary focus:outline-none focus:border-accent transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs text-secondary/70 mb-1">语言</label>
              <select
                value={meta.language || 'zh-CN'}
                onChange={(e) => setMeta({ ...meta, language: e.target.value })}
                className="w-full bg-raised border border-border rounded px-3 py-1.5 text-sm text-primary focus:outline-none focus:border-accent transition-colors"
              >
                <option value="zh-CN">简体中文</option>
                <option value="zh-TW">繁体中文</option>
                <option value="en">English</option>
                <option value="ja">日本語</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs text-secondary/70 mb-1">简介</label>
            <textarea
              value={meta.description || ''}
              onChange={(e) => setMeta({ ...meta, description: e.target.value })}
              rows={2}
              className="w-full bg-raised border border-border rounded px-3 py-1.5 text-sm text-primary focus:outline-none focus:border-accent transition-colors resize-none"
            />
          </div>

          {/* Cover generation section */}
          <div className="border-t border-border pt-5">
            <h3 className="text-sm font-semibold text-secondary mb-3 tracking-wide">封面生成</h3>

            {/* Style tags */}
            <div className="mb-3">
              <label className="block text-xs text-secondary/70 mb-1.5">风格标签</label>
              <div className="flex flex-wrap gap-1.5">
                {PRESET_TAGS.map((tag) => {
                  const selected = selectedTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      className={`text-xs px-2 py-0.5 rounded-full border transition-colors ${
                        selected
                          ? 'bg-accent/20 text-accent border-accent/40'
                          : 'bg-transparent text-secondary border-border hover:border-border-light'
                      }`}
                      onClick={() => {
                        setSelectedTags((prev) =>
                          selected ? prev.filter((t) => t !== tag) : [...prev, tag],
                        );
                      }}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Prompt editor */}
            <div className="mb-3">
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs text-secondary/70">AI 提示词</label>
                {promptEdited && (
                  <button
                    onClick={handleResetPrompt}
                    className="text-xs text-accent hover:text-accent-hover transition-colors"
                  >
                    恢复默认
                  </button>
                )}
              </div>
              <textarea
                value={prompt}
                onChange={(e) => { setPrompt(e.target.value); setPromptEdited(true); }}
                rows={3}
                className="w-full bg-raised border border-border rounded px-3 py-2 text-sm text-primary focus:outline-none focus:border-accent transition-colors resize-y font-mono leading-relaxed"
                placeholder="输入书名和作者后自动生成提示词，也可直接编辑..."
              />
            </div>

            {/* Generate button */}
            <button
              onClick={handleGenerate}
              disabled={loading || !meta.title}
              className="w-full btn-primary py-2.5 flex items-center justify-center gap-2"
            >
              {loading ? (
                <>
                  <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                  <span>生成中…</span>
                </>
              ) : (
                <>
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M9.937 15.5A2 2 0 008.5 14.063l-6.135-1.582a.5.5 0 010-.962L8.5 9.936A2 2 0 009.937 8.5l1.582-6.135a.5.5 0 01.963 0L14.063 8.5A2 2 0 0015.5 9.937l6.135 1.582a.5.5 0 010 .962L15.5 14.063a2 2 0 00-1.437 1.437l-1.582 6.135a.5.5 0 01-.963 0z" />
                  </svg>
                  <span>生成封面</span>
                </>
              )}
            </button>

            {/* Cover candidates */}
            {candidates.length > 0 && (
              <div className="mt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-secondary/60">已生成 {candidates.length} 个封面</span>
                </div>

                {/* Selected cover preview */}
                {selectedCover && (
                  <div className="flex justify-center">
                    <img
                      src={selectedCover.url}
                      alt="封面预览"
                      className="max-h-48 rounded shadow-lg border border-border"
                    />
                  </div>
                )}

                {/* Candidate thumbnails */}
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {candidates.map((candidate) => (
                    <div
                      key={candidate.id}
                      className={`relative shrink-0 w-14 rounded overflow-hidden cursor-pointer border-2 transition-colors group ${
                        candidate.id === selectedCoverId
                          ? 'border-accent'
                          : 'border-transparent hover:border-border-light'
                      }`}
                      onClick={() => setSelectedCoverId(candidate.id)}
                    >
                      <img src={candidate.url} alt="" className="w-14 h-18 object-cover" />
                      {candidate.id === selectedCoverId && (
                        <div className="absolute inset-0 bg-accent/10 flex items-center justify-center">
                          <svg className="w-3.5 h-3.5 text-accent" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M20 6L9 17l-5-5" />
                          </svg>
                        </div>
                      )}
                      <button
                        className="absolute top-0.5 right-0.5 w-3.5 h-3.5 rounded-full bg-overlay/60 text-bg opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-xs leading-none"
                        onClick={(e) => { e.stopPropagation(); handleRemoveCandidate(candidate.id); }}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>

                {/* Selected cover prompt display */}
                {selectedCover && (
                  <div className="bg-raised rounded p-2.5">
                    <p className="text-xs text-secondary/60 mb-1">使用提示词:</p>
                    <p className="text-xs text-secondary leading-relaxed">{selectedCover.prompt}</p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex justify-end gap-3 px-6 py-4 border-t border-border sticky bottom-0 bg-surface">
          <button onClick={onClose} className="btn-ghost">取消</button>
          <button
            onClick={handleSave}
            disabled={saving || !meta.title}
            className="btn-primary"
          >
            {saving ? '保存中...' : bookId ? '保存' : '应用'}
          </button>
        </div>
      </div>
    </div>
  );
}
