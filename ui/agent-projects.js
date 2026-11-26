import { getSetting, putSetting, removeSetting } from '../extension/db.js';

export const absolutePath = path => typeof path === 'string' && /^(?:\/|[a-z]:[\\/]|\\\\)/i.test(path);

const sourceKey = agent => 'agent-source:' + (agent === 'cowork' ? 'claude' : agent);
export const getProjectSource = agent => getSetting(sourceKey(agent));
export const saveProjectSource = (agent, handle) => putSetting(sourceKey(agent), handle);
export const removeProjectSource = agent => removeSetting(sourceKey(agent));

export function projectSourceInfo(agent, platform) {
  const mac = /Mac/i.test(platform);
  const windows = /Win/i.test(platform);
  if (agent === 'cursor') {
    if (windows) return { path: '%APPDATA%\\Cursor\\User\\workspaceStorage', directory: true };
    const config = mac ? '~/Library/Application Support' : '~/.config';
    return { path: config + '/Cursor/User/workspaceStorage', directory: true };
  }
  if (windows) {
    return { path: agent === 'codex' ? '%USERPROFILE%\\.codex\\.codex-global-state.json' : '%USERPROFILE%\\.claude.json' };
  }
  return { path: agent === 'codex' ? '~/.codex/.codex-global-state.json' : '~/.claude.json' };
}

export async function pickProjectSource(agent) {
  const options = { id: sourceKey(agent).replace(':', '-') };
  if (agent === 'cursor') return window.showDirectoryPicker({ ...options, mode: 'read' });
  const [handle] = await window.showOpenFilePicker({
    ...options, types: [{ description: 'Archivo de proyectos JSON', accept: { 'application/json': ['.json'] } }],
  });
  return handle;
}

export async function readProjectSource(handle) {
  return handle.kind === 'directory' ? discoverAgentProjects(handle) : readWorkspace(await handle.getFile());
}

export function workspacePaths(data) {
  const paths = new Set();
  function add(path) {
    if (typeof path === 'string' && path.startsWith('file://')) {
      try {
        const url = new URL(path);
        path = decodeURIComponent(url.pathname);
        if (url.hostname) path = '//' + url.hostname + path;
        else if (/^\/[a-z]:\//i.test(path)) path = path.slice(1);
      } catch { return; }
    }
    if (absolutePath(path)) paths.add(path);
  }
  const entries = value => Array.isArray(value) ? value : [];
  for (const entry of entries(data?.folders)) add(entry?.path);
  add(data?.folder);
  for (const entry of entries(data?.backupWorkspaces?.folders)) add(entry?.folderUri);
  for (const path of Object.keys(data?.profileAssociations?.workspaces || {})) add(path);
  for (const path of entries(data?.['electron-saved-workspace-roots'])) add(path);
  for (const entry of Object.values(data?.['local-projects'] || {})) {
    for (const path of entries(entry?.rootPaths)) add(path);
  }
  for (const path of Object.keys(data?.projects || {})) add(path);
  return [...paths];
}

async function readWorkspace(file) {
  if (file.size > 16 * 1024 * 1024) throw new Error('El archivo de proyectos debe pesar hasta 16 MB.');
  return workspacePaths(JSON.parse(await file.text()));
}

async function discoverAgentProjects(directory) {
  if (!['User', 'workspaceStorage'].includes(directory.name)) {
    throw new Error('Elegí la carpeta workspaceStorage de Cursor.');
  }
  let storage = directory;
  if (directory.name === 'User') storage = await directory.getDirectoryHandle('workspaceStorage');
  const paths = new Set();
  for await (const [, handle] of storage.entries()) {
    if (handle.kind !== 'directory') continue;
    try {
      const file = await (await handle.getFileHandle('workspace.json')).getFile();
      for (const path of await readWorkspace(file)) paths.add(path);
    } catch (error) {
      // Cursor can leave entries without workspace metadata or with malformed JSON.
      if (error.name !== 'NotFoundError' && !(error instanceof SyntaxError)) throw error;
    }
  }
  return [...paths];
}
