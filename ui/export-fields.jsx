import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Select } from 'radix-ui';
import { Check, ChevronDown, Copy } from 'lucide-react';
import { Button } from './components/button';
import { Textarea } from './components/textarea';
import { Checkbox } from './components/checkbox';
import { NativeSelect, NativeSelectOption } from './components/native-select';
import { notice } from '../extension/feedback.js';
import { agentIcons } from './agent-icons';
import { agents } from './export-agents';
import { pickProjectSource, projectSourceInfo, readProjectSource, removeProjectSource, saveProjectSource } from './agent-projects.js';

function AgentMenu({ select }) {
  const [value, setValue] = useState(select.value);
  useEffect(() => {
    const sync = () => setValue(select.value);
    select.addEventListener('change', sync);
    return () => select.removeEventListener('change', sync);
  }, [select]);
  const Icon = agentIcons[value];
  return <Select.Root value={value} onValueChange={next => {
    setValue(next);
    select.value = next;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }}>
    <Select.Trigger asChild>
      <Button id="export-agent-trigger" type="button" variant="outline" className="export-select justify-between" aria-labelledby="export-agent-label">
        <span className="export-agent-value"><Icon aria-hidden="true" /><Select.Value>{agents[value]}</Select.Value></span>
        <Select.Icon asChild><ChevronDown className="export-chevron" aria-hidden="true" /></Select.Icon>
      </Button>
    </Select.Trigger>
    <Select.Portal container={select.closest('dialog')}>
      <Select.Content className="agent-menu" position="popper" sideOffset={5} align="start" collisionPadding={12}>
        <Select.Viewport>
          <Select.Group>
            {Object.entries(agents).map(([id, label]) => {
              const AgentIcon = agentIcons[id];
              return <Select.Item key={id} value={id} className="agent-option">
                <AgentIcon aria-hidden="true" />
                <Select.ItemText>{label}</Select.ItemText>
                <Select.ItemIndicator><Check aria-hidden="true" /></Select.ItemIndicator>
              </Select.Item>;
            })}
          </Select.Group>
        </Select.Viewport>
      </Select.Content>
    </Select.Portal>
  </Select.Root>;
}

export function mountAgentMenu(container, select) {
  const root = createRoot(container);
  flushSync(() => root.render(<AgentMenu select={select} />));
}

export function mountSelection(container, groups, scope, onChange, observePreview) {
  const root = createRoot(container);
  function render(chosen, include = () => true) {
    const visible = groups.map(group => ({ ...group, records: group.records.filter(include) })).filter(group => group.records.length);
    const records = visible.flatMap(group => group.records);
    const scopeLabel = records.length === groups.reduce((total, group) => total + group.records.length, 0) ? scope : 'Todos los resultados';
    const state = items => {
      const n = items.filter(item => chosen.has(item.id)).length;
      return n === items.length && n > 0 ? true : n ? 'indeterminate' : false;
    };
    const toggle = items => {
      const next = new Set(chosen);
      const remove = state(items) === true;
      for (const item of items) remove ? next.delete(item.id) : next.add(item.id);
      render(next, include);
    };
    const field = (items, label, children) => <label>
      <Checkbox aria-label={label} checked={state(items)} onCheckedChange={() => toggle(items)} />{children}
    </label>;
    flushSync(() => root.render(<>
      {records.length ? field(records, scopeLabel, scopeLabel) : <p>No hay reportes que coincidan con los filtros.</p>}
      {visible.map(group => <fieldset key={group.key}><legend>{field(group.records, group.title, group.title)}</legend>
        {group.records.map(item => <div key={item.id}>{field([item], item.comment, <>
          <img ref={observePreview} alt="" loading="lazy" src={item.image || undefined} data-preview={item.id} /><span className="export-selection-comment">{item.comment}</span>
        </>)}</div>)}
      </fieldset>)}
    </>));
    onChange(records.filter(item => chosen.has(item.id)), chosen);
  }
  return render;
}

function ProjectImport({ agent, handle, count, onSourceChange }) {
  const [busy, setBusy] = useState(false);
  const feedback = useRef(null);
  const action = useRef(null);
  const platform = navigator.userAgentData?.platform || navigator.platform;
  const source = projectSourceInfo(agent, platform);

  async function importProjects() {
    setBusy(true);
    notice(feedback.current);
    try {
      const chosen = handle || await pickProjectSource(agent);
      if (handle && await handle.requestPermission({ mode: 'read' }) !== 'granted') {
        throw new Error('Autorizá la lectura en Chrome para actualizar los proyectos.');
      }
      const paths = await readProjectSource(chosen);
      let remembered = true;
      if (!handle) {
        try { await saveProjectSource(agent, chosen); }
        catch { remembered = false; }
      }
      onSourceChange(agent, chosen, paths, remembered);
      if (!remembered) notice(feedback.current, 'Importación para esta página', {
        description: 'Chrome no pudo guardar el acceso a la fuente.',
      });
    } catch (error) {
      if (error.name === 'AbortError') return;
      notice(feedback.current, 'No se pudo leer la fuente de proyectos', {
        kind: 'error', description: error instanceof SyntaxError ? 'Elegí un archivo JSON válido.' : error.message,
      });
    } finally {
      setBusy(false);
    }
  }
  async function resetImport() {
    setBusy(true);
    notice(feedback.current);
    try {
      await removeProjectSource(agent);
      onSourceChange(agent, undefined, []);
      requestAnimationFrame(() => action.current?.focus());
    } catch (error) {
      notice(feedback.current, 'No se pudo quitar la importación', { kind: 'error', description: error.message });
    } finally {
      setBusy(false);
    }
  }
  async function copySourcePath() {
    try {
      await navigator.clipboard.writeText(source.path);
      notice(feedback.current, 'Ruta copiada', { kind: 'success' });
    } catch {
      notice(feedback.current, 'Seleccioná la ruta para copiarla', { description: 'Chrome no permitió copiar al portapapeles.' });
    }
  }
  return <details className="repo-import">
    <summary><ChevronDown aria-hidden="true" />Importar proyectos</summary>
    <div className="repo-source" aria-busy={busy}>
      {handle ? <p role="status"><strong>{handle.name}</strong> · {count === null ? 'Actualizá para volver a leer la fuente' :
        count === 1 ? '1 proyecto disponible' : count + ' proyectos disponibles'}</p> : <>
        <p>{agent === 'cowork' ? 'Elegí el archivo de proyectos recientes de Claude Code. Cowork usa esa misma lista.' :
          'Elegí ' + (source.directory ? 'la carpeta' : 'el archivo') + ' que usa ' + agents[agent] + ' para guardar sus proyectos.'} No hace falta exportarlo.</p>
        <div className="repo-source-path">
          <Textarea aria-label="Ruta sugerida del agente" value={source.path} readOnly rows={2}
            className="min-h-9 resize-none font-mono text-xs md:text-xs" onFocus={event => event.currentTarget.select()} />
          <Button size="icon" type="button" variant="outline" aria-label="Copiar ruta sugerida" title="Copiar ruta sugerida" onClick={copySourcePath}>
            <Copy aria-hidden="true" />
          </Button>
        </div>
        {/Mac/i.test(platform) ? <p>Copiá la ruta. En el selector de Chrome, presioná <kbd>⌘</kbd> + <kbd>⇧</kbd> + <kbd>G</kbd> y pegala.</p> :
          <p>Copiá la ruta y pegala en el selector de Chrome.</p>}
      </>}
      <div className="flex flex-wrap gap-2">
        <Button ref={action} id="import-projects" type="button" size="sm" variant="outline" disabled={busy} onClick={importProjects}>
          {handle ? 'Actualizar proyectos' : source.directory ? 'Elegir carpeta' : 'Elegir archivo'}
        </Button>
        {handle && <Button id="reset-projects" type="button" size="sm" variant="ghost" disabled={busy} onClick={resetImport}>
          Quitar importación
        </Button>}
      </div>
      <div ref={feedback} />
    </div>
  </details>;
}

export function mountProjectControls(menu, importer, onChange, onSourceChange) {
  const menuRoot = createRoot(menu);
  const importRoot = createRoot(importer);
  return (agent, paths, selected, handle, count) => flushSync(() => {
    menuRoot.render(<NativeSelect id="export-project" className="export-select" value={selected} title={selected || undefined}
      onChange={event => onChange(event.target.value)}>
      <NativeSelectOption value="">Sin proyecto asignado</NativeSelectOption>
      {paths.map(path => <NativeSelectOption key={path} value={path} title={path}>
        {path.replace(/[\\/]+$/, '').split(/[\\/]/).at(-1) || path}
      </NativeSelectOption>)}
    </NativeSelect>);
    importRoot.render(<ProjectImport key={agent} agent={agent} handle={handle} count={count} onSourceChange={onSourceChange} />);
  });
}
