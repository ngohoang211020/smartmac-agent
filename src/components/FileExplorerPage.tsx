import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FolderOpen,
  FileText,
  FileCode,
  FileImage,
  ArrowUp,
  RefreshCw,
  FolderPlus,
  FilePlus,
  Upload,
  Download,
  Save,
  Trash2,
  Edit3,
  Copy,
  Check,
  Search,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  WrapText,
  ChevronRight,
} from 'lucide-react';
import type { Lang } from '../i18n';
import { smartConfirm } from './ConfirmModal';

interface FileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: number;
  extension: string;
}

interface FilePreview {
  path: string;
  name: string;
  size: number;
  content: string;
  truncated: boolean;
  isBinary: boolean;
  mimeType: string;
  imageDataUrl?: string;
}

function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

const CODE_EXTS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.yml', '.yaml', '.env',
  '.sh', '.bash', '.zsh', '.py', '.go', '.rs', '.java', '.sql', '.conf', '.nginx',
  '.css', '.html', '.xml', '.toml', '.ini', '.dockerfile', '.md',
]);
const IMG_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico']);

export function FileExplorerPage({
  lang,
  onToast,
}: {
  lang: Lang;
  onToast: (msg: string, type?: 'ok' | 'err') => void;
}) {
  const isVi = lang === 'vi';
  const [bookmarks, setBookmarks] = useState<Array<{ label: string; path: string }>>([]);
  const [fsMeta, setFsMeta] = useState<{ platform: string; inDocker: boolean; hostMounted: boolean }>({
    platform: '',
    inDocker: false,
    hostMounted: false,
  });
  const [currentPath, setCurrentPath] = useState('');
  const [pathInput, setPathInput] = useState('');
  const [parentPath, setParentPath] = useState('');
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [showHidden, setShowHidden] = useState(true);
  const [filterQuery, setFilterQuery] = useState('');
  const [loadingList, setLoadingList] = useState(false);

  // Create Folder / New File / Rename inline modals
  const [createMode, setCreateMode] = useState<'none' | 'folder' | 'file'>('none');
  const [createName, setCreateName] = useState('');
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  // Code Editor State
  const [preview, setPreview] = useState<FilePreview | null>(null);
  const [editorContent, setEditorContent] = useState('');
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [downloadingPath, setDownloadingPath] = useState<string | null>(null);
  const [wordWrap, setWordWrap] = useState(false);
  const [fullscreenEditor, setFullscreenEditor] = useState(false);
  const [copiedEditor, setCopiedEditor] = useState(false);

  const fileUploadRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  const isDirty = Boolean(preview && !preview.isBinary && editorContent !== preview.content);

  const loadDirectory = async (dirPath?: string, hidden = showHidden) => {
    setLoadingList(true);
    try {
      const qs = new URLSearchParams();
      if (dirPath) qs.set('path', dirPath);
      qs.set('hidden', hidden ? 'true' : 'false');
      const res = await fetch(`/api/files/list?${qs.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error || 'Failed to open directory', 'err');
        return;
      }
      setCurrentPath(data.currentPath || '');
      setPathInput(data.currentPath || '');
      setParentPath(data.parentPath || '');
      setEntries(data.entries || []);
    } catch (err: any) {
      onToast(err?.message || 'Directory error', 'err');
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    fetch('/api/files/bookmarks')
      .then((r) => r.json())
      .then((d) => {
        setBookmarks(d.bookmarks || []);
        setFsMeta({
          platform: d.platform || '',
          inDocker: Boolean(d.inDocker),
          hostMounted: Boolean(d.hostMounted),
        });
        loadDirectory(d.defaultPath || undefined, true);
      })
      .catch(() => {
        loadDirectory(undefined, true);
      });
  }, []);

  const openFilePreview = async (entry: FileEntry) => {
    if (isDirty) {
      const discard = await smartConfirm({
        title: isVi ? 'File đang có thay đổi chưa lưu' : 'Unsaved Changes',
        message: isVi
          ? `Bạn chưa lưu thay đổi ở "${preview?.name}". Bỏ thay đổi và mở "${entry.name}"?`
          : `You have unsaved changes in "${preview?.name}". Discard and open "${entry.name}"?`,
        confirmText: isVi ? 'Bỏ thay đổi' : 'Discard',
        cancelText: isVi ? 'Ở lại' : 'Stay',
        variant: 'warning',
      });
      if (!discard) return;
    }

    setLoadingPreview(true);
    try {
      const res = await fetch(`/api/files/preview?path=${encodeURIComponent(entry.path)}`);
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error || 'Cannot read file', 'err');
        return;
      }
      setPreview(data);
      setEditorContent(data.content || '');
    } catch (err: any) {
      onToast(err?.message || 'Preview error', 'err');
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleSaveFile = async () => {
    if (!preview || preview.isBinary || saving) return;
    setSaving(true);
    try {
      const res = await fetch('/api/files/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: preview.path, content: editorContent }),
      });
      const data = await res.json();
      if (data.ok) {
        setPreview({ ...preview, content: editorContent, size: new Blob([editorContent]).size });
        onToast(isVi ? `Đã lưu ${preview.name}!` : `Saved ${preview.name}!`);
        loadDirectory(currentPath);
      } else {
        onToast(data.error || 'Failed to save file', 'err');
      }
    } finally {
      setSaving(false);
    }
  };

  // Cmd+S / Ctrl+S shortcut to save active file
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        if (preview && !preview.isBinary) {
          e.preventDefault();
          handleSaveFile();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [preview, editorContent, saving]);

  const handleDownloadFile = async (targetPath: string, fallbackName: string) => {
    setDownloadingPath(targetPath);
    try {
      const res = await fetch(`/api/files/download-data?path=${encodeURIComponent(targetPath)}`);
      const data = await res.json();
      if (!res.ok || !data.ok || !data.base64) {
        onToast(data.error || 'Download failed', 'err');
        return;
      }
      const bin = atob(data.base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: data.mimeType || 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = data.name || fallbackName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onToast(isVi ? `Đã tải xuống ${data.name}` : `Downloaded ${data.name}`);
    } catch (err: any) {
      onToast(err?.message || 'Download error', 'err');
    } finally {
      setDownloadingPath(null);
    }
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      onToast(isVi ? 'File vượt quá giới hạn 15MB' : 'File exceeds 15MB limit', 'err');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const resultStr = String(reader.result || '');
      const base64 = resultStr.includes(',') ? resultStr.split(',')[1] : resultStr;
      try {
        const res = await fetch('/api/files/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dirPath: currentPath, filename: file.name, base64 }),
        });
        const data = await res.json();
        if (data.ok) {
          onToast(isVi ? `Đã tải lên ${file.name}` : `Uploaded ${file.name}`);
          loadDirectory(currentPath);
        } else {
          onToast(data.error || 'Upload failed', 'err');
        }
      } catch (err: any) {
        onToast(err?.message || 'Upload error', 'err');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = createName.trim();
    if (!name || !currentPath) return;
    const sep = currentPath.endsWith('/') ? '' : '/';
    const targetPath = `${currentPath}${sep}${name}`;
    try {
      if (createMode === 'folder') {
        const res = await fetch('/api/files/mkdir', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: targetPath }),
        });
        const data = await res.json();
        if (data.ok) {
          onToast(isVi ? `Đã tạo thư mục "${name}"` : `Created folder "${name}"`);
        } else {
          onToast(data.error || 'Failed to create folder', 'err');
        }
      } else if (createMode === 'file') {
        const res = await fetch('/api/files/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: targetPath, content: '' }),
        });
        const data = await res.json();
        if (data.ok) {
          onToast(isVi ? `Đã tạo file "${name}"` : `Created file "${name}"`);
          setPreview({
            path: targetPath,
            name,
            size: 0,
            content: '',
            truncated: false,
            isBinary: false,
            mimeType: 'text/plain',
          });
          setEditorContent('');
        } else {
          onToast(data.error || 'Failed to create file', 'err');
        }
      }
      setCreateMode('none');
      setCreateName('');
      loadDirectory(currentPath);
    } catch (err: any) {
      onToast(err?.message || 'Operation failed', 'err');
    }
  };

  const handleRenameSubmit = async (oldPath: string) => {
    const nextName = renameValue.trim();
    if (!nextName) {
      setRenamingPath(null);
      return;
    }
    try {
      const res = await fetch('/api/files/rename', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ oldPath, newName: nextName }),
      });
      const data = await res.json();
      if (data.ok) {
        onToast(isVi ? `Đã đổi tên thành "${nextName}"` : `Renamed to "${nextName}"`);
        if (preview?.path === oldPath) {
          setPreview({ ...preview, path: data.newPath, name: nextName });
        }
        loadDirectory(currentPath);
      } else {
        onToast(data.error || 'Rename failed', 'err');
      }
    } finally {
      setRenamingPath(null);
    }
  };

  const handleTrashEntry = async (entry: FileEntry) => {
    const ok = await smartConfirm({
      title: isVi ? `Xóa "${entry.name}"?` : `Move "${entry.name}" to Trash?`,
      message: isVi
        ? `Chuyển ${entry.isDirectory ? 'thư mục' : 'tệp'} "${entry.name}" vào Thùng rác?`
        : `Move ${entry.isDirectory ? 'folder' : 'file'} "${entry.name}" to Trash?`,
      confirmText: isVi ? 'Chuyển vào Thùng rác' : 'Move to Trash',
      cancelText: isVi ? 'Hủy' : 'Cancel',
      variant: 'danger',
    });
    if (!ok) return;
    const res = await fetch('/api/files/trash', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: entry.path }),
    });
    const data = await res.json();
    if (data.ok) {
      onToast(data.message || 'Moved to Trash');
      if (preview?.path === entry.path) setPreview(null);
      loadDirectory(currentPath);
    } else {
      onToast(data.error || 'Delete failed', 'err');
    }
  };

  const filteredEntries = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((e) => e.name.toLowerCase().includes(q));
  }, [entries, filterQuery]);

  const breadcrumbs = useMemo(() => {
    if (!currentPath) return [];
    const parts = currentPath.split('/').filter(Boolean);
    const items: Array<{ label: string; path: string }> = [{ label: '/', path: '/' }];
    let acc = '';
    for (const part of parts) {
      acc += '/' + part;
      items.push({ label: part, path: acc });
    }
    return items;
  }, [currentPath]);

  const lineCount = useMemo(() => Math.max(1, editorContent.split('\n').length), [editorContent]);

  return (
    <div className="space-y-4">
      {/* Top Toolbar: Bookmarks + Breadcrumbs + Quick Actions */}
      <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs space-y-3">
        {/* Bookmarks Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {fsMeta.platform && (
              <span
                className={`px-2 py-1 rounded-lg text-[10px] font-extrabold uppercase tracking-wider border ${
                  fsMeta.hostMounted
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : fsMeta.inDocker
                    ? 'bg-amber-50 text-amber-700 border-amber-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                {fsMeta.hostMounted
                  ? '🖥️ Linux Host VM'
                  : fsMeta.inDocker
                  ? '🐳 Container FS'
                  : fsMeta.platform === 'darwin'
                  ? '🍎 macOS'
                  : fsMeta.platform === 'win32'
                  ? '🪟 Windows'
                  : `🐧 ${fsMeta.platform}`}
              </span>
            )}
            {bookmarks.map((b) => (
              <button
                key={b.path}
                onClick={() => loadDirectory(b.path)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                  currentPath === b.path
                    ? 'bg-[#F26522] text-white shadow-2xs'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
              >
                {b.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              onClick={() => {
                const next = !showHidden;
                setShowHidden(next);
                loadDirectory(currentPath, next);
              }}
              className={`px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 border cursor-pointer transition ${
                showHidden
                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                  : 'bg-slate-100 text-slate-600 border-slate-200'
              }`}
              title={isVi ? 'Hiện / ẩn file cấu hình bắt đầu bằng dấu chấm (.env, .gitignore)' : 'Toggle hidden dotfiles (.env)'}
            >
              {showHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span>{isVi ? 'Dotfiles' : 'Hidden'}</span>
            </button>

            <button
              onClick={() => {
                setCreateMode('file');
                setCreateName('');
              }}
              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold flex items-center gap-1 cursor-pointer"
            >
              <FilePlus className="w-3.5 h-3.5 text-[#F26522]" />
              <span>{isVi ? '+ File' : '+ File'}</span>
            </button>

            <button
              onClick={() => {
                setCreateMode('folder');
                setCreateName('');
              }}
              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold flex items-center gap-1 cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5 text-[#F26522]" />
              <span>{isVi ? '+ Thư mục' : '+ Folder'}</span>
            </button>

            <input ref={fileUploadRef} type="file" onChange={handleUploadFile} className="hidden" />
            <button
              onClick={() => fileUploadRef.current?.click()}
              className="px-2.5 py-1 rounded-lg bg-[#1B2537] hover:bg-slate-800 text-white font-bold flex items-center gap-1 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-[#F26522]" />
              <span>{isVi ? 'Upload' : 'Upload'}</span>
            </button>
          </div>
        </div>

        {/* Helpful hint when running inside Docker without -v /:/hostfs */}
        {fsMeta.inDocker && !fsMeta.hostMounted && (
          <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-800 flex items-center justify-between gap-2">
            <span>
              {isVi
                ? '⚠️ Đang xem filesystem bên trong Container Alpine (nên không thấy /etc/nginx hay /home của VM). Hãy nâng cấp Agent / deploy bản mới (đã tự gắn -v /:/hostfs) để truy cập toàn bộ thư mục thật của máy chủ VM!'
                : '⚠️ Viewing isolated Alpine container filesystem (host /etc/nginx and /home are not mounted). Upgrade container with -v /:/hostfs (included in latest CI/CD & Auto-Join) to browse the real VM host!'}
            </span>
          </div>
        )}

        {/* Path Navigation + Filter Row */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => loadDirectory(parentPath)}
            disabled={!parentPath || parentPath === currentPath}
            className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 disabled:opacity-40 cursor-pointer shrink-0"
            title={isVi ? 'Lên thư mục cha' : 'Up one level'}
          >
            <ArrowUp className="w-4 h-4" />
          </button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              loadDirectory(pathInput);
            }}
            className="flex-1 min-w-[200px] flex items-center gap-1.5"
          >
            <input
              type="text"
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 font-mono text-xs text-slate-800 focus:outline-none focus:border-[#F26522]"
              placeholder="/path/to/directory"
            />
          </form>

          <div className="relative w-52">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder={isVi ? 'Lọc nhanh tên file...' : 'Filter files...'}
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-[#F26522]"
            />
          </div>

          <button
            onClick={() => loadDirectory(currentPath)}
            disabled={loadingList}
            className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer shrink-0"
            title={isVi ? 'Làm mới' : 'Refresh'}
          >
            <RefreshCw className={`w-4 h-4 ${loadingList ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Clickable Breadcrumbs */}
        {breadcrumbs.length > 0 && (
          <div className="flex items-center gap-1 flex-wrap text-[11px] text-slate-500 font-mono">
            {breadcrumbs.map((bc, idx) => (
              <React.Fragment key={bc.path}>
                {idx > 0 && <ChevronRight className="w-3 h-3 text-slate-300" />}
                <button
                  onClick={() => loadDirectory(bc.path)}
                  className={`px-1.5 py-0.5 rounded hover:bg-orange-50 hover:text-[#F26522] cursor-pointer ${
                    idx === breadcrumbs.length - 1 ? 'font-bold text-slate-800' : ''
                  }`}
                >
                  {bc.label}
                </button>
              </React.Fragment>
            ))}
          </div>
        )}

        {/* Inline Create File / Folder Form */}
        {createMode !== 'none' && (
          <form onSubmit={handleCreateSubmit} className="flex items-center gap-2 pt-2 border-t border-slate-100 text-xs">
            <span className="font-bold text-[#F26522]">
              {createMode === 'folder' ? (isVi ? 'Tên thư mục mới:' : 'New folder:') : isVi ? 'Tên file mới:' : 'New file:'}
            </span>
            <input
              type="text"
              autoFocus
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
              placeholder={createMode === 'folder' ? 'my-folder' : 'docker-compose.yml'}
              className="flex-1 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 font-mono text-xs text-slate-900 focus:outline-none focus:border-[#F26522]"
            />
            <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#F26522] text-white font-bold cursor-pointer">
              {isVi ? 'Tạo' : 'Create'}
            </button>
            <button
              type="button"
              onClick={() => setCreateMode('none')}
              className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-600 font-bold cursor-pointer"
            >
              {isVi ? 'Hủy' : 'Cancel'}
            </button>
          </form>
        )}
      </div>

      {/* Main Split Workspace: File List + Pro Code Editor */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Directory Listing */}
        {!fullscreenEditor && (
          <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden flex flex-col h-[68vh]">
            <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-[11px] font-bold text-slate-500">
              <span>
                {filteredEntries.length} {isVi ? 'mục' : 'items'}
              </span>
              <span className="font-mono text-[10px] truncate max-w-[200px]">{currentPath}</span>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {filteredEntries.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  {isVi ? 'Thư mục trống hoặc không có file khớp.' : 'Directory is empty.'}
                </div>
              ) : (
                filteredEntries.map((entry) => {
                  const isSelected = preview?.path === entry.path;
                  const isCode = CODE_EXTS.has(entry.extension) || entry.name.startsWith('.env');
                  const isImg = IMG_EXTS.has(entry.extension);
                  return (
                    <div
                      key={entry.path}
                      onClick={() => {
                        if (renamingPath === entry.path) return;
                        if (entry.isDirectory) loadDirectory(entry.path);
                        else openFilePreview(entry);
                      }}
                      className={`px-3 py-2 flex items-center justify-between gap-2 text-xs cursor-pointer transition group ${
                        isSelected ? 'bg-orange-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        {entry.isDirectory ? (
                          <FolderOpen className="w-4 h-4 text-amber-500 shrink-0" />
                        ) : isImg ? (
                          <FileImage className="w-4 h-4 text-emerald-500 shrink-0" />
                        ) : isCode ? (
                          <FileCode className="w-4 h-4 text-indigo-500 shrink-0" />
                        ) : (
                          <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                        )}

                        {renamingPath === entry.path ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              handleRenameSubmit(entry.path);
                            }}
                            onClick={(e) => e.stopPropagation()}
                            className="flex-1 flex items-center gap-1"
                          >
                            <input
                              type="text"
                              autoFocus
                              value={renameValue}
                              onChange={(e) => setRenameValue(e.target.value)}
                              onBlur={() => handleRenameSubmit(entry.path)}
                              className="w-full px-2 py-0.5 rounded bg-white border border-[#F26522] font-mono text-xs text-slate-900"
                            />
                          </form>
                        ) : (
                          <div className="min-w-0">
                            <div
                              className={`truncate ${
                                entry.isDirectory ? 'font-bold text-slate-900' : 'font-medium text-slate-800'
                              }`}
                              title={entry.name}
                            >
                              {entry.name}
                            </div>
                            <div className="text-[10px] text-slate-400 font-mono">
                              {entry.isDirectory ? 'Folder' : formatFileSize(entry.size)}
                            </div>
                          </div>
                        )}
                      </div>

                      <div
                        className="flex items-center gap-0.5 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {!entry.isDirectory && (
                          <button
                            onClick={() => handleDownloadFile(entry.path, entry.name)}
                            disabled={downloadingPath === entry.path}
                            className="p-1.5 rounded-md text-emerald-600 hover:bg-emerald-50 cursor-pointer"
                            title={isVi ? 'Tải xuống file này' : 'Download file'}
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          onClick={() => {
                            setRenamingPath(entry.path);
                            setRenameValue(entry.name);
                          }}
                          className="p-1.5 rounded-md text-slate-500 hover:bg-slate-200 cursor-pointer"
                          title={isVi ? 'Đổi tên' : 'Rename'}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleTrashEntry(entry)}
                          className="p-1.5 rounded-md text-rose-500 hover:bg-rose-50 cursor-pointer"
                          title={isVi ? 'Chuyển vào Thùng rác' : 'Move to Trash'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Right: Code Editor / Image Preview / Download Panel */}
        <div
          className={`${
            fullscreenEditor ? 'lg:col-span-12 h-[78vh]' : 'lg:col-span-7 h-[68vh]'
          } bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden flex flex-col`}
        >
          {loadingPreview ? (
            <div className="flex-1 flex items-center justify-center text-xs text-slate-400 gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-[#F26522]" />
              <span>{isVi ? 'Đang tải nội dung file...' : 'Loading file...'}</span>
            </div>
          ) : !preview ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8 space-y-2 text-slate-400">
              <FileCode className="w-10 h-10 opacity-40" />
              <div className="text-sm font-bold text-slate-700">
                {isVi ? 'Chọn 1 file bên trái để xem, chỉnh sửa hoặc tải xuống' : 'Select a file to view, edit, or download'}
              </div>
              <p className="text-xs max-w-sm">
                {isVi
                  ? 'Hỗ trợ chỉnh sửa trực tiếp file cấu hình (.env, docker-compose.yml, nginx.conf, JSON, script...), lưu nhanh bằng Cmd/Ctrl+S, xem ảnh và tải về máy.'
                  : 'Edit config files (.env, docker-compose.yml, nginx.conf, JSON) with Cmd/Ctrl+S, preview images, or download directly.'}
              </p>
            </div>
          ) : (
            <>
              {/* Editor Header */}
              <div className="px-3.5 py-2.5 bg-[#1B2537] text-white flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="min-w-0 flex items-center gap-2">
                  <FileCode className="w-4 h-4 text-[#F26522] shrink-0" />
                  <span className="text-xs font-extrabold truncate">{preview.name}</span>
                  <span className="text-[10px] font-mono text-slate-400">{formatFileSize(preview.size)}</span>
                  {isDirty && (
                    <span className="px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[9px] font-extrabold">
                      ● {isVi ? 'Chưa lưu' : 'Unsaved'}
                    </span>
                  )}
                  {preview.truncated && (
                    <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[9px] font-bold">
                      512KB Preview
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 text-xs shrink-0">
                  {!preview.isBinary && (
                    <>
                      <button
                        onClick={() => setWordWrap((w) => !w)}
                        className={`p-1.5 rounded-lg cursor-pointer transition ${
                          wordWrap ? 'bg-[#F26522] text-white' : 'bg-white/10 text-slate-300 hover:bg-white/20'
                        }`}
                        title={isVi ? 'Bật/tắt tự xuống dòng (Word Wrap)' : 'Toggle Word Wrap'}
                      >
                        <WrapText className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(editorContent);
                          setCopiedEditor(true);
                          setTimeout(() => setCopiedEditor(false), 1500);
                        }}
                        className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 cursor-pointer"
                        title={isVi ? 'Copy nội dung' : 'Copy content'}
                      >
                        {copiedEditor ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        onClick={handleSaveFile}
                        disabled={saving || !isDirty}
                        className="px-3 py-1.5 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white font-extrabold flex items-center gap-1 cursor-pointer disabled:opacity-40"
                        title="Cmd+S / Ctrl+S"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{saving ? (isVi ? 'Đang lưu...' : 'Saving...') : isVi ? 'Lưu (⌘S)' : 'Save'}</span>
                      </button>
                    </>
                  )}

                  <button
                    onClick={() => handleDownloadFile(preview.path, preview.name)}
                    disabled={downloadingPath === preview.path}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{isVi ? 'Tải về' : 'Download'}</span>
                  </button>

                  <button
                    onClick={() => setFullscreenEditor((f) => !f)}
                    className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 cursor-pointer"
                    title={fullscreenEditor ? (isVi ? 'Thu nhỏ' : 'Exit Fullscreen') : isVi ? 'Phóng to trình soạn thảo' : 'Fullscreen Editor'}
                  >
                    {fullscreenEditor ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              {/* Editor / Preview Body */}
              {preview.imageDataUrl ? (
                <div className="flex-1 bg-slate-950 flex items-center justify-center p-6 overflow-auto">
                  <img
                    src={preview.imageDataUrl}
                    alt={preview.name}
                    className="max-w-full max-h-full rounded-lg shadow-xl border border-slate-800"
                  />
                </div>
              ) : preview.isBinary ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
                  <FileText className="w-10 h-10 text-slate-400" />
                  <div className="text-sm font-bold text-slate-800">{preview.name}</div>
                  <p className="text-xs text-slate-500">
                    {isVi
                      ? 'Đây là file nhị phân (binary) — hãy bấm "Tải về" để mở trên máy tính của bạn.'
                      : 'Binary file — click Download to open it locally on your computer.'}
                  </p>
                  <button
                    onClick={() => handleDownloadFile(preview.path, preview.name)}
                    className="px-4 py-2 rounded-xl bg-[#F26522] hover:bg-orange-600 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>{isVi ? `Tải xuống (${formatFileSize(preview.size)})` : `Download (${formatFileSize(preview.size)})`}</span>
                  </button>
                </div>
              ) : (
                <div className="flex-1 flex overflow-hidden bg-[#0B1120] text-slate-100 font-mono text-xs relative">
                  {/* Line Numbers Gutter */}
                  <div
                    ref={gutterRef}
                    className="w-12 py-3 pr-2.5 text-right text-slate-500 bg-[#0F172A] border-r border-slate-800 select-none overflow-hidden leading-6 shrink-0"
                  >
                    {Array.from({ length: lineCount }, (_, idx) => (
                      <div key={idx}>{idx + 1}</div>
                    ))}
                  </div>
                  {/* Code Textarea */}
                  <textarea
                    ref={textareaRef}
                    value={editorContent}
                    onChange={(e) => setEditorContent(e.target.value)}
                    onScroll={(e) => {
                      if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop;
                    }}
                    spellCheck={false}
                    wrap={wordWrap ? 'soft' : 'off'}
                    className="flex-1 p-3 bg-transparent text-slate-100 focus:outline-none resize-none leading-6 overflow-auto"
                  />
                </div>
              )}

              {/* Editor Status Bar */}
              <div className="px-3.5 py-1.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[10px] font-mono text-slate-500 shrink-0">
                <span className="truncate max-w-[65%]">{preview.path}</span>
                <span>
                  {!preview.isBinary ? `${lineCount} lines • UTF-8` : preview.mimeType}
                </span>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
