import { mountAgentMenu } from './export-agent-menu';
import { setupExportDialog } from './export-controller';

export function setupExport(host = {}) {
  return setupExportDialog(host, document, mountAgentMenu);
}
