import { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/use-auth';
import { apiUpload } from '../hooks/use-api';
import { UploadIcon } from '../components/icons';

export function UploadPage() {
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const { token } = useAuth();
  const navigate = useNavigate();

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files[0];
    if (f && /\.(epub|txt)$/i.test(f.name)) {
      setFile(f);
    } else {
      setError('仅支持 EPUB 和 TXT 文件');
    }
  };

  const handleUpload = async () => {
    if (!file || !token) return;
    setUploading(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('file', file);
      const result = await apiUpload('/books/upload', formData, token) as { id: number };
      if (result.id) {
        navigate(`/book/${result.id}`);
      } else {
        setError('上传失败：未返回有效的书籍 ID');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '上传失败');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto px-6 py-10">
      <h2 className="text-xl font-bold mb-6 text-primary">上传书籍</h2>

      {error && <div className="bg-danger/10 border border-danger/20 text-danger text-sm p-3 rounded mb-4">{error}</div>}

      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        onClick={() => inputRef.current?.click()}
        className={`border-2 border-dashed rounded-lg p-12 text-center cursor-pointer transition-colors ${
          dragging ? 'border-accent bg-accent/5' : 'border-border hover:border-border-light'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".epub,.txt"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) setFile(f);
          }}
          className="hidden"
        />
        <div className="text-secondary mb-4 flex justify-center"><UploadIcon size={48} /></div>
        {file ? (
          <div>
            <p className="font-medium text-primary">{file.name}</p>
            <p className="text-sm text-secondary mt-1">{(file.size / 1024 / 1024).toFixed(2)} MB</p>
          </div>
        ) : (
          <div>
            <p className="text-secondary">拖拽文件到此处，或点击选择</p>
            <p className="text-sm text-secondary/60 mt-1">支持 EPUB、TXT 格式，最大 100MB</p>
          </div>
        )}
      </div>

      {file && (
        <button
          onClick={handleUpload}
          disabled={uploading}
          className="w-full mt-4 btn-primary py-2.5"
        >
          {uploading ? '上传中...' : '上传'}
        </button>
      )}
    </div>
  );
}
