import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { exportSettingsKey, reportPaths } from '../extension/export-paths.js';
import { useState } from 'react';
import { NativeSelect, NativeSelectOption } from './components/native-select';
import { agentIcons } from './agent-icons';
import { agents } from './export-agents';
import { setupExportDialog } from './export-controller';
import { ExportDialog } from './export-view';
import { notice } from '../extension/feedback.js';

// Native selection keeps the popup and focus inside the shadow dialog.
function mountNativeAgentMenu(container, source) {
  const root = createRoot(container);
  function AgentMenu() {
    const [agent, setAgent] = useState(source.value);
    const Icon = agentIcons[agent];
    return <div className="export-native-agent">
      <Icon aria-hidden="true" />
      <NativeSelect id="export-agent-trigger" aria-labelledby="export-agent-label" className="export-select" value={agent}
        onChange={event => {
          const selected = event.target.value;
          setAgent(selected);
          source.value = selected;
          source.dispatchEvent(new Event('change', { bubbles: true }));
        }}>
        {Object.entries(agents).map(([id, label]) => <NativeSelectOption key={id} value={id}>{label}</NativeSelectOption>)}
      </NativeSelect>
    </div>;
  }
  flushSync(() => root.render(<AgentMenu />));
  return () => root.unmount();
}

async function copyPrompt(dialog, value) {
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(value); return; } catch {}
  }
  const input = document.createElement('textarea');
  input.className = 'sr-only';
  input.value = value;
  const focused = dialog.getRootNode().activeElement;
  dialog.append(input);
  input.select();
  try {
    if (!document.execCommand('copy')) throw new Error('Chrome no pudo copiar el prompt.');
  } finally {
    input.remove();
    focused?.focus({ preventScroll: true });
  }
}

export function mountPageExport(container, send, onError) {
  let cleanup;
  let dialog;
  let controller;
  let request = 0;

  function close() {
    request++;
    cleanup?.();
  }

  return {
    get isOpen() { return !!dialog?.open; },
    async open(selection, trigger) {
      close();
      const serial = request;
      const fields = { id: selection.id, path: selection.relativePath };
      try {
        const { report, projectId, root, folderName } = await send('share-report', fields);
        const key = exportSettingsKey(projectId);
        const settings = (await chrome.storage.local.get(key))[key] ?? {};
        if (serial !== request) return;

        const view = createRoot(container);
        flushSync(() => view.render(<ExportDialog />));
        dialog = container.querySelector('dialog');
        const current = dialog;
        cleanup = () => {
          current.close();
          controller?.destroy();
          view.unmount();
          dialog = controller = cleanup = undefined;
          if (trigger?.isConnected && trigger.checkVisibility()) trigger.focus({ preventScroll: true });
        };
        current.addEventListener('close', () => { if (dialog === current) close(); }, { once: true });
        controller = setupExportDialog({
          report,
          settings,
          remember: prefs => chrome.storage.local.set({ [key]: prefs }),
          reportFolder: root ? '' : folderName,
          context: item => ({ ...item, ...reportPaths(root || folderName, selection.relativePath) }),
          openChat: link => send('open-export-chat', { link }),
          copy: text => copyPrompt(current, text),
          saveManifest: async prompt => (await send('export-manifest', { ...fields, prompt })).path,
          loadProjects: async agent => (await send('export-projects', { agent })).paths,
          manageProjects: agent => send('export-project-import', { ...fields, agent }).catch(error => {
            notice(current.querySelector('#export-message'), 'No se pudo abrir Reportes', { kind: 'error', description: error.message });
          }),
        }, container, mountNativeAgentMenu);
      } catch (error) {
        if (serial !== request) return;
        close();
        onError(error);
      }
    },
    close,
    reloadProjects() { if (dialog?.open) void controller?.reloadProjects(); },
  };
}
