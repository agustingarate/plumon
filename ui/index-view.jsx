import { renderToStaticMarkup } from 'react-dom/server';
import { Share2, Copy, Eye, TriangleAlert } from 'lucide-react';
import { Alert, AlertTitle, AlertDescription } from './components/alert';
import { Button } from './components/button';
import { Field, FieldGroup, FieldLabel } from './components/field';
import { NativeSelect, NativeSelectOption } from './components/native-select';
import { Input } from './components/input';
import { Separator } from './components/separator';
import { noticeMarkup } from './feedback-view';
import { agentIcons, FigmaMark } from './agent-icons';
import { ClassificationFields } from './classification-fields';
import { StatusChip, statusIcons } from './status-chip';
import { agents } from './export-agents';

const search = renderToStaticMarkup(
  <>
  <FieldGroup className="index-search">
    <Field className="gap-2">
      <FieldLabel htmlFor="search">Buscar reportes</FieldLabel>
      <Input id="search" type="search" autoComplete="off" placeholder="Comentario, web, sesión o ID" />
    </Field>
  </FieldGroup>
  <div id="report-filters"><ClassificationFields prefix="filter" /></div>
  </>
);
const link = renderToStaticMarkup(
  <Button asChild variant="outline" size="sm">
    <a href="__INDEX_HREF__">__INDEX_LABEL__</a>
  </Button>
);

const destinations = [['Figma', FigmaMark], ['Claude', agentIcons.claude], [agents.codex, agentIcons.codex], ['Cursor', agentIcons.cursor]];
const exportButton = renderToStaticMarkup(
  <Button type="button" variant="outline" size="sm" data-export="__SCOPE__" aria-label="__LABEL__" title={'__LABEL__ · ' + destinations.map(([name]) => name).join(' · ')}>
    <Share2 data-icon="inline-start" aria-hidden="true" />
    <Separator orientation="vertical" className="export-divider" />
    <span className="export-icons" aria-hidden="true">
      {destinations.slice(0, 3).map(([name, Icon]) => <span key={name} data-brand={name}><Icon /></span>)}
      {destinations.length > 3 && <small>+{destinations.length - 3}</small>}
    </span>
  </Button>
);

const classifyButton = renderToStaticMarkup(<Button type="button" data-classify="" variant="outline" size="sm">Clasificar</Button>);

const previewLabel = 'Ver captura en otra pestaña';
const previewProps = { variant: 'outline', size: 'icon-sm', title: previewLabel, 'aria-label': previewLabel, 'data-capture': '' };
const previewButton = renderToStaticMarkup(<Button type="button" {...previewProps}><Eye aria-hidden="true" /></Button>);
const previewLink = renderToStaticMarkup(
  <Button asChild {...previewProps}><a href="__CAPTURE__" target="_blank" rel="noopener"><Eye aria-hidden="true" /></a></Button>,
);

function Choice({ id, label, options }) {
  return <Field><FieldLabel htmlFor={id}>{label}</FieldLabel><NativeSelect id={id} className="export-select">
    {options.map(([value, name]) => <NativeSelectOption key={value} value={value}>{name}</NativeSelectOption>)}
  </NativeSelect></Field>;
}

const exportDialog = renderToStaticMarkup(
  <dialog id="export-dialog" aria-labelledby="export-title">
    <div className="export-layout">
      <div className="export-heading"><h2 id="export-title">Exportar reportes</h2>
        <Button id="export-close" variant="ghost" size="sm">Cerrar</Button></div>
      <figure id="export-summary" className="export-comment" hidden><figcaption>Comentario del reporte</figcaption><blockquote /></figure>
      <div id="export-filters"><ClassificationFields prefix="export" /></div>
      <div id="export-list" aria-label="Reportes para exportar"></div>
      <FieldGroup className="export-fields">
        <Field>
          <FieldLabel id="export-agent-label" htmlFor="export-agent-trigger">Agente</FieldLabel>
          <div id="export-agent-menu" />
          <select id="export-agent" hidden>
            {Object.entries(agents).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </select>
        </Field>
        <Choice id="export-task" label="Acción" options={[['resolve', 'Resolver reportes'], ['figma', 'Enviar a Figma']]} />
        <div id="export-mode-field"><Choice id="export-mode" label="Tareas" options={[['together', 'Una tarea'], ['separate', 'Una tarea por reporte']]} /></div>
        <Field id="export-figma-field" hidden><FieldLabel htmlFor="export-figma">Enlace a la página de Figma</FieldLabel>
          <Input id="export-figma" type="url" placeholder="https://www.figma.com/design/…?node-id=…" /><div id="export-figma-notice" /></Field>
        <Field><FieldLabel htmlFor="export-project">Proyecto en el agente</FieldLabel><div id="export-project-menu" /></Field>
      </FieldGroup>
      <div id="export-project-import" />
      <Alert id="export-figma-alert" hidden><TriangleAlert aria-hidden="true" /><AlertTitle>Conexión con Figma</AlertTitle><AlertDescription>Conectá el MCP remoto de Figma en el agente elegido y verificá que tengas permiso de edición en la página.</AlertDescription></Alert>
      <footer><p id="export-count" role="status"></p><div id="export-message" />
        <div className="export-actions"><div className="copy-control"><Button id="export-copy" variant="outline"><Copy data-icon="inline-start" />Copiar</Button><NativeSelect id="export-copy-target" aria-label="Contenido para copiar" /></div>
          <Button id="export-open">Abrir chat</Button></div>
        <div id="export-reopen"></div><Button id="export-advanced" size="sm" variant="link" hidden>Continuar en Reportes</Button>
      </footer>
    </div>
  </dialog>
);
const chipTemplates = Object.fromEntries(Object.keys(statusIcons).map(icon => [icon, renderToStaticMarkup(
  <StatusChip label="__FIELD__" name="__VALUE__" color="#010203" icon={icon} />
)]));
process.stdout.write(JSON.stringify({ chipTemplates, classifyButton, search, link, exportButton, exportDialog, noticeMarkup, previewButton, previewLink }));
