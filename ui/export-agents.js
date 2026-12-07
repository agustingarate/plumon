import { classificationLines } from '../extension/classification.js';

// The offline index resolves paths at export time so a copied session still works.
export function localPath(url) {
  if (url.protocol !== 'file:') throw new Error('Abrí el index.html desde la carpeta local de reportes.');
  const path = decodeURIComponent(url.pathname);
  if (url.hostname) return '//' + url.hostname + path;
  return /^\/[a-z]:\//i.test(path) ? path.slice(1) : path;
}

const taskInstructions = 'La implementación de cada reporte se debe hacer en una tarea independiente, identificada por el ID del reporte. Mostrá la lista de tareas propuestas y preguntale al usuario si confirma la creación y el inicio de las tareas y qué modelo quiere usar. Si el modelo se elige en la interfaz, pedile que lo seleccione allí. Esperá la confirmación y la elección del modelo antes de crear las tareas o hacer cambios. Solicitá los permisos que correspondan para ejecutarlas.';

export function manifestPrompt(path, separate) {
  const reference = 'Leé el archivo local con la selección completa y las rutas de las capturas: ' + path;
  return separate ? taskInstructions + '\n\n' + reference : reference;
}

export function exportPrompt(reports, { repository, figma, separate }) {
  const task = figma
    ? 'Usá el MCP de Figma para exportar los reportes seleccionados a esta página: ' + figma +
      '\nCreá un frame por ID con el PNG original y el comentario como texto editable. Agrupá los frames por sesión. Si el frame con ese ID ya existe, actualizalo.'
    : 'Resolvé los reportes de feedback visual seleccionados. Revisá la captura y el contexto de cada reporte, localizá el código relevante y verificá el resultado.';
  const parts = separate ? [taskInstructions, task] : [task];
  if (repository && !figma) parts.push('Repositorio del proyecto: ' + repository);
  for (const report of reports) {
    parts.push([
      'Reporte ' + report.id + ' · ' + report.session,
      'Comentario: ' + report.comment,
      ...classificationLines(report),
      'Página: ' + report.url,
      ...(report.target ? ['Selección: ' + report.target] : []),
      ...(report.viewport ? ['Área visible (px CSS): ' + report.viewport] : []),
      ...(report.markdown ? ['Contexto técnico y selección: ' + report.markdown] : []),
      'Captura original: ' + report.png,
    ].join('\n'));
  }
  return parts.join('\n\n');
}

export const agents = { cursor: 'Cursor', claude: 'Claude Code', cowork: 'Claude Cowork', codex: 'ChatGPT' };

export function agentLink(agent, prompt, repository, files = []) {
  const encoded = encodeURIComponent(prompt);
  const folder = encodeURIComponent(repository || '');
  switch (agent) {
    case 'cursor': return 'cursor://anysphere.cursor-deeplink/prompt?text=' + encoded;
    case 'codex': return 'codex://new?prompt=' + encoded + (folder ? '&path=' + folder : '');
    case 'cowork': return 'claude://cowork/new?q=' + encoded + (folder ? '&folder=' + folder : '') +
      files.map(file => '&file=' + encodeURIComponent(file)).join('');
    case 'claude': return 'claude://code/new?q=' + encoded + (folder ? '&folder=' + folder : '');
    default: throw new Error('Elegí un agente disponible.');
  }
}
