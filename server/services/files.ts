import fs from 'fs/promises';
import fsSync from 'fs';
import path from 'path';
import os from 'os';
import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

export function isRunningInDocker(): boolean {
  return fsSync.existsSync('/.dockerenv');
}

export function hasHostFsMounted(): boolean {
  return fsSync.existsSync('/hostfs/etc') || fsSync.existsSync('/hostfs/home');
}

export interface FileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: number;
  extension: string;
}

export function getBookmarks() {
  const home = os.homedir();
  const platform = os.platform();
  const inDocker = isRunningInDocker();
  const hostMounted = hasHostFsMounted();

  const candidates: Array<{ label: string; path: string; icon: string }> = [];

  if (platform === 'linux') {
    if (hostMounted) {
      // Real Host VM filesystem mounted at /hostfs
      candidates.push(
        { label: 'VM Root (/)', path: '/hostfs', icon: 'HardDrive' },
        { label: 'VM /home', path: '/hostfs/home', icon: 'Home' },
        { label: 'Nginx (/etc/nginx)', path: '/hostfs/etc/nginx', icon: 'Globe' },
        { label: 'VM /etc', path: '/hostfs/etc', icon: 'Settings' },
        { label: 'Web (/var/www)', path: '/hostfs/var/www', icon: 'Globe' },
        { label: 'Logs (/var/log)', path: '/hostfs/var/log', icon: 'FileText' },
        { label: 'Apps (/opt)', path: '/hostfs/opt', icon: 'Grid' },
        { label: 'SmartMac Data', path: process.env.SMARTMAC_DATA_DIR || '/app/data', icon: 'FolderGit2' }
      );
    } else {
      // Bare-metal Linux or Docker without /hostfs
      candidates.push(
        { label: 'Root (/)', path: '/', icon: 'HardDrive' },
        { label: 'Home (~)', path: home, icon: 'Home' },
        { label: 'Nginx (/etc/nginx)', path: '/etc/nginx', icon: 'Globe' },
        { label: '/etc', path: '/etc', icon: 'Settings' },
        { label: 'Web (/var/www)', path: '/var/www', icon: 'Globe' },
        { label: '/var/log', path: '/var/log', icon: 'FileText' },
        { label: '/opt', path: '/opt', icon: 'Grid' },
        { label: 'SmartMac Data', path: process.env.SMARTMAC_DATA_DIR || '/app/data', icon: 'FolderGit2' }
      );
    }
  } else if (platform === 'darwin') {
    candidates.push(
      { label: 'Home (~)', path: home, icon: 'Home' },
      { label: 'Desktop', path: path.join(home, 'Desktop'), icon: 'Monitor' },
      { label: 'Downloads', path: path.join(home, 'Downloads'), icon: 'Download' },
      { label: 'Documents', path: path.join(home, 'Documents'), icon: 'FileText' },
      { label: 'Applications', path: '/Applications', icon: 'Grid' },
      { label: '/etc', path: '/etc', icon: 'Settings' },
      { label: 'Workspace', path: process.cwd(), icon: 'FolderGit2' }
    );
  } else if (platform === 'win32') {
    candidates.push(
      { label: 'Home', path: home, icon: 'Home' },
      { label: 'Desktop', path: path.join(home, 'Desktop'), icon: 'Monitor' },
      { label: 'Downloads', path: path.join(home, 'Downloads'), icon: 'Download' },
      { label: 'Documents', path: path.join(home, 'Documents'), icon: 'FileText' },
      { label: 'C:\\', path: 'C:\\', icon: 'HardDrive' },
      { label: 'Workspace', path: process.cwd(), icon: 'FolderGit2' }
    );
  }

  // Only return folders that actually exist on this OS!
  const bookmarks = candidates.filter((c) => {
    try {
      return fsSync.existsSync(c.path);
    } catch {
      return false;
    }
  });

  const defaultPath = hostMounted ? '/hostfs/home' : platform === 'linux' ? '/' : home;
  return {
    bookmarks,
    platform,
    inDocker,
    hostMounted,
    defaultPath: fsSync.existsSync(defaultPath) ? defaultPath : home,
  };
}

export async function listDirectory(dirPath?: string, showHidden = false): Promise<{
  currentPath: string;
  parentPath: string;
  entries: FileEntry[];
}> {
  const resolved = dirPath ? path.resolve(dirPath.replace(/^~/, os.homedir())) : os.homedir();
  const dirEntries = await fs.readdir(resolved, { withFileTypes: true });
  const entries: FileEntry[] = [];

  for (const d of dirEntries) {
    if (!showHidden && d.name.startsWith('.')) continue;
    const fullPath = path.join(resolved, d.name);
    try {
      const stat = await fs.stat(fullPath);
      entries.push({
        name: d.name,
        path: fullPath,
        isDirectory: d.isDirectory(),
        size: stat.size,
        modifiedAt: stat.mtimeMs,
        extension: d.isDirectory() ? '' : path.extname(d.name).toLowerCase(),
      });
    } catch {
      // Broken symlink or permission denied
      entries.push({
        name: d.name,
        path: fullPath,
        isDirectory: d.isDirectory(),
        size: 0,
        modifiedAt: 0,
        extension: '',
      });
    }
  }

  entries.sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return {
    currentPath: resolved,
    parentPath: path.dirname(resolved),
    entries,
  };
}

function guessMimeType(ext: string): string {
  const e = ext.toLowerCase();
  const map: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.pdf': 'application/pdf',
    '.zip': 'application/zip',
    '.gz': 'application/gzip',
    '.tar': 'application/x-tar',
    '.json': 'application/json',
    '.yml': 'text/yaml',
    '.yaml': 'text/yaml',
    '.txt': 'text/plain',
    '.log': 'text/plain',
    '.md': 'text/markdown',
    '.js': 'text/javascript',
    '.ts': 'text/typescript',
    '.html': 'text/html',
    '.css': 'text/css',
    '.csv': 'text/csv',
    '.sql': 'application/sql',
  };
  return map[e] || 'application/octet-stream';
}

export async function readFilePreview(filePath: string): Promise<{
  path: string;
  name: string;
  size: number;
  content: string;
  truncated: boolean;
  isBinary: boolean;
  mimeType: string;
  imageDataUrl?: string;
}> {
  const resolved = path.resolve(filePath.replace(/^~/, os.homedir()));
  const stat = await fs.stat(resolved);
  if (stat.isDirectory()) {
    throw new Error('Cannot preview a directory');
  }

  const ext = path.extname(resolved).toLowerCase();
  const mimeType = guessMimeType(ext);

  // Inline image preview for common image formats up to 3 MB
  if (mimeType.startsWith('image/') && stat.size <= 3 * 1024 * 1024) {
    const imgBuf = await fs.readFile(resolved);
    return {
      path: resolved,
      name: path.basename(resolved),
      size: stat.size,
      content: '',
      truncated: false,
      isBinary: true,
      mimeType,
      imageDataUrl: `data:${mimeType};base64,${imgBuf.toString('base64')}`,
    };
  }

  const maxBytes = 512 * 1024; // 512 KB text editor preview
  const handle = await fs.open(resolved, 'r');
  try {
    const buf = Buffer.alloc(Math.min(stat.size, maxBytes));
    const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
    const slice = buf.subarray(0, bytesRead);

    // Check for null bytes to detect binary
    const isBinary = slice.includes(0);
    return {
      path: resolved,
      name: path.basename(resolved),
      size: stat.size,
      content: isBinary ? '[Binary file — click Download to save locally]' : slice.toString('utf-8'),
      truncated: stat.size > maxBytes,
      isBinary,
      mimeType,
    };
  } finally {
    await handle.close();
  }
}

export async function readFileForDownload(filePath: string): Promise<{
  resolved: string;
  name: string;
  size: number;
  mimeType: string;
  base64: string;
}> {
  const resolved = path.resolve(filePath.replace(/^~/, os.homedir()));
  const stat = await fs.stat(resolved);
  if (stat.isDirectory()) {
    throw new Error('Cannot download a directory directly');
  }
  const maxDownloadBytes = 15 * 1024 * 1024; // 15 MB safety limit
  if (stat.size > maxDownloadBytes) {
    throw new Error(`File too large for web download (${Math.round(stat.size / (1024 * 1024))} MB > 15 MB limit)`);
  }
  const buf = await fs.readFile(resolved);
  const ext = path.extname(resolved).toLowerCase();
  return {
    resolved,
    name: path.basename(resolved),
    size: stat.size,
    mimeType: guessMimeType(ext),
    base64: buf.toString('base64'),
  };
}

export async function saveUploadedBase64File(
  dirPath: string,
  filename: string,
  base64: string
): Promise<{ ok: boolean; path: string; size: number }> {
  const safeName = path.basename(filename || 'upload.bin');
  const resolvedDir = path.resolve((dirPath || os.homedir()).replace(/^~/, os.homedir()));
  const dest = path.join(resolvedDir, safeName);
  const buf = Buffer.from(base64, 'base64');
  await fs.mkdir(resolvedDir, { recursive: true });
  await fs.writeFile(dest, buf);
  return { ok: true, path: dest, size: buf.length };
}

export async function saveTextFile(filePath: string, content: string): Promise<{ ok: boolean; path: string }> {
  const resolved = path.resolve(filePath.replace(/^~/, os.homedir()));
  await fs.mkdir(path.dirname(resolved), { recursive: true });
  await fs.writeFile(resolved, content, 'utf-8');
  return { ok: true, path: resolved };
}

export async function createFolder(folderPath: string): Promise<{ ok: boolean; path: string }> {
  const resolved = path.resolve(folderPath.replace(/^~/, os.homedir()));
  await fs.mkdir(resolved, { recursive: true });
  return { ok: true, path: resolved };
}

export async function renameEntry(oldPath: string, newName: string): Promise<{ ok: boolean; newPath: string }> {
  const resolvedOld = path.resolve(oldPath.replace(/^~/, os.homedir()));
  const resolvedNew = path.join(path.dirname(resolvedOld), path.basename(newName));
  await fs.rename(resolvedOld, resolvedNew);
  return { ok: true, newPath: resolvedNew };
}

export async function moveToTrash(targetPath: string): Promise<{ ok: boolean; message: string }> {
  const resolved = path.resolve(targetPath.replace(/^~/, os.homedir()));
  const trashDir =
    os.platform() === 'darwin'
      ? path.join(os.homedir(), '.Trash')
      : path.join(os.homedir(), '.SmartMac-Trash');
  await fs.mkdir(trashDir, { recursive: true });
  const trashPath = path.join(trashDir, `${Date.now()}_${path.basename(resolved)}`);
  await fs.rename(resolved, trashPath);
  return { ok: true, message: `Moved ${path.basename(resolved)} to Trash` };
}

export async function revealInFinder(targetPath: string): Promise<{ ok: boolean; message: string }> {
  const resolved = path.resolve(targetPath.replace(/^~/, os.homedir()));
  const platform = os.platform();
  if (platform === 'darwin') {
    await execFileAsync('open', ['-R', resolved]);
    return { ok: true, message: `Revealed ${path.basename(resolved)} in Finder` };
  } else if (platform === 'win32') {
    await execFileAsync('explorer.exe', [`/select,${resolved}`]).catch(() => {});
    return { ok: true, message: `Revealed ${path.basename(resolved)} in Windows Explorer` };
  } else {
    await execFileAsync('xdg-open', [path.dirname(resolved)]);
    return { ok: true, message: `Opened folder in File Manager` };
  }
}

export async function searchFilesInDir(dirPath: string, query: string): Promise<FileEntry[]> {
  const resolved = path.resolve(dirPath.replace(/^~/, os.homedir()));
  const q = query.toLowerCase();
  const results: FileEntry[] = [];

  async function walk(current: string, depth: number) {
    if (depth > 2 || results.length >= 60) return;
    let items;
    try {
      items = await fs.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const item of items) {
      if (item.name.startsWith('.') || item.name === 'node_modules') continue;
      const full = path.join(current, item.name);
      if (item.name.toLowerCase().includes(q)) {
        try {
          const st = await fs.stat(full);
          results.push({
            name: item.name,
            path: full,
            isDirectory: item.isDirectory(),
            size: st.size,
            modifiedAt: st.mtimeMs,
            extension: item.isDirectory() ? '' : path.extname(item.name).toLowerCase(),
          });
        } catch {
          // ignore
        }
      }
      if (item.isDirectory() && results.length < 60) {
        await walk(full, depth + 1);
      }
    }
  }

  await walk(resolved, 0);
  return results;
}
