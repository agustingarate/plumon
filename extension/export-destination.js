import { agentOperation, isNative, withDestination } from './destination.js';
import { writeFile } from './report.js';
import { absolutePath } from './agent-projects.js';

import { inFolder } from './export-paths.js';

export async function destinationPath(project) {
  const token = isNative(project.destination) ? project.destination : project.folderLink;
  if (token && await chrome.permissions.contains({ permissions: ['nativeMessaging'] })) {
    try { return await agentOperation('destination-path', { destination: token.id }); } catch {}
  }
  const saved = project.destinationPath;
  return absolutePath(saved) && !/[\r\n\0]/.test(saved) ? saved : '';
}

export async function writeManifest(destination, root, prompt) {
  const name = 'seleccion-' + crypto.randomUUID() + '.md';
  await withDestination(destination, folder => writeFile(folder, name, prompt));
  return inFolder(root, name);
}

export async function openExportChat(link) {
  const key = crypto.randomUUID();
  await chrome.storage.session.set({ ['export-link:' + key]: link });
  try { await chrome.tabs.create({ url: chrome.runtime.getURL('launch.html#' + key) }); }
  catch (error) { await chrome.storage.session.remove('export-link:' + key); throw error; }
}
