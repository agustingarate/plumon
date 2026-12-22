export const exportSettingsKey = projectId => 'feedback-visual:export:' + projectId;

export function inFolder(root, relative) {
  if (/^(?:[a-z]:|\\\\)/i.test(root) && root.includes('\\')) {
    return root.replace(/[\\/]+$/, '') + '\\' + relative.replaceAll('/', '\\');
  }
  return root.replace(/\/+$/, '') + '/' + relative;
}

export function reportPaths(root, relativePath) {
  const prefix = inFolder(root, relativePath + '/');
  return { png: prefix + 'captura.png', markdown: prefix + 'reporte.md' };
}
