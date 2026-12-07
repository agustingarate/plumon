export { mountCaptureViewer } from './capture-viewer';
import { ClassificationFields } from './classification-fields';
import { StatusSettings } from './status-settings';
import { SettingsShell } from './settings-shell';
import { createRef, useImperativeHandle, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { CircleHelpIcon, FolderOpenIcon, Trash2Icon } from 'lucide-react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from './components/alert-dialog';
import { Badge } from './components/badge';
import { Button } from './components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/card';
import { Field, FieldDescription, FieldGroup, FieldLabel } from './components/field';
import { Input } from './components/input';
import { NativeSelect, NativeSelectOption } from './components/native-select';
import { Separator } from './components/separator';
import { Textarea } from './components/textarea';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './components/tooltip';

function ProjectCard() {
  return (
    <section data-ready hidden aria-labelledby="project-title">
      <Card>
        <CardHeader>
          <CardTitle id="project-title" role="heading" aria-level={2}>Web o proyecto</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <form id="project-form">
            <FieldGroup className="gap-4">
              <Field>
                <FieldLabel htmlFor="project-name">Nombre del proyecto <span className="font-normal text-muted-foreground">(opcional)</span></FieldLabel>
                <Input id="project-name" type="text" maxLength={80} />
              </Field>
              <Field>
                <FieldLabel htmlFor="project-webs">Webs del proyecto</FieldLabel>
                <Textarea id="project-webs" rows={2} placeholder="https://ejemplo.com" aria-describedby="project-hint" required />
                <FieldDescription id="project-hint">Ingresá una URL por línea. Cada web se identifica por protocolo, host y puerto.</FieldDescription>
              </Field>
              <div><Button id="save-project" type="submit" variant="outline">Guardar proyecto</Button></div>
            </FieldGroup>
          </form>
          <div id="project-notice" className="notice" />
        </CardContent>
      </Card>
    </section>
  );
}

function DestinationCard() {
  return (
    <section data-ready hidden aria-labelledby="destination-title">
      <Card>
        <CardHeader>
          <CardTitle id="destination-title" role="heading" aria-level={2}>Carpeta de destino</CardTitle>
          <CardDescription id="folder-state" />
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p id="folder-name" className="break-words text-sm font-medium">Cargando…</p>
          <div className="flex flex-wrap gap-2">
            <Button id="choose" type="button" disabled>Elegir carpeta</Button>
            <Button id="legacy" type="button" variant="outline" hidden>Asignar carpeta anterior</Button>
            <Button id="authorize" type="button" variant="outline" hidden>Autorizar escritura</Button>
            <Button id="open-folder" type="button" variant="outline" disabled>
              <FolderOpenIcon data-icon="inline-start" aria-hidden="true" />Abrir carpeta
            </Button>
            <div className="flex items-center gap-1">
              <Button id="rebuild" type="button" variant="outline" disabled>Actualizar lista de reportes</Button>
              <TooltipProvider delayDuration={250}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label="Qué hace Actualizar lista de reportes">
                      <CircleHelpIcon aria-hidden="true" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent className="max-w-72">
                    Regenera el índice general y los de cada sesión a partir de los reportes guardados. Sirve si moviste, borraste o agregaste reportes a mano.
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </div>
          </div>
          <div id="session-info" className="grid gap-3" hidden>
            <Separator />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Badge id="session-state" variant="outline" role="status" />
              <Button id="toggle-session" type="button" variant="outline" size="sm">Activar sesión</Button>
            </div>
            <Separator />
          </div>
          <p className="text-sm text-muted-foreground">Abrí <code>index.html</code> para ver el índice general y acceder a los índices por sesión.</p>
          <div id="folder-notice" className="notice" />
        </CardContent>
      </Card>
    </section>
  );
}

function DraftDeleteDialog({ control, onDelete }) {
  const [request, setRequest] = useState(null);
  const [open, setOpen] = useState(false);
  useImperativeHandle(control, () => next => {
    setRequest(next);
    setOpen(true);
  }, []);
  const total = request?.ids.length;
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogContent onCloseAutoFocus={event => {
        event.preventDefault();
        const trigger = request?.trigger;
        (trigger?.isConnected && !trigger.disabled ? trigger : document.querySelector('#drafts-title'))?.focus();
      }}>
        <AlertDialogHeader>
          <AlertDialogTitle>{total === 1 ? '¿Eliminar este borrador?' : `¿Eliminar los ${total} borradores?`}</AlertDialogTitle>
          <AlertDialogDescription>
            Los borradores seleccionados se eliminarán. Los reportes guardados se conservan.
            {request?.hasPending && ' Los archivos de un guardado interrumpido pueden quedar en la carpeta.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => onDelete(request.ids)}>Eliminar</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function OptionsView() {
  return (
    <SettingsShell page="options.html">
      <span id="version" hidden />
      <div id="reload-notice" className="notice" />
      <div className="grid items-start gap-4 md:grid-cols-2">
        <ProjectCard />
        <DestinationCard />
      </div>
      <section data-ready hidden aria-labelledby="classification-heading">
        <Card>
          <CardHeader>
            <CardTitle id="classification-heading" role="heading" aria-level={2}>Clasificación de reportes</CardTitle>
            <CardDescription>Elegí un color, escribí el nombre y usá + para agregar un estado al proyecto.</CardDescription>
          </CardHeader>
          <CardContent><div id="status-settings" /></CardContent>
        </Card>
      </section>
    </SettingsShell>
  );
}

function DraftsView({ deleteControl, onDelete }) {
  return (
    <SettingsShell page="drafts.html">
      <section aria-labelledby="drafts-title">
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col gap-1.5">
              <CardTitle id="drafts-title" role="heading" aria-level={2} tabIndex={-1}>Borradores</CardTitle>
              <CardDescription id="draft-count" role="status">Cargando…</CardDescription>
            </div>
            <Button id="delete-drafts" type="button" variant="outline" size="sm" disabled>
              <Trash2Icon data-icon="inline-start" aria-hidden="true" />Eliminar todos
            </Button>
          </CardHeader>
          <CardContent>
            <ul id="drafts" className="drafts" />
            <div id="draft-notice" className="notice mt-3" />
          </CardContent>
        </Card>
      </section>
      <DraftDeleteDialog control={deleteControl} onDelete={onDelete} />
    </SettingsShell>
  );
}

function DraftRow({ draft }) {
  const { date, url, path } = draft.details;
  return (
    <div className="relative">
      <details>
        <summary className="pr-12">
          {new URL(url).host + path} · <time dateTime={date.iso}>{date.iso.slice(0, 16).replace('T', ' ')}</time>
          <span data-draft-project className="block pl-4 font-normal text-muted-foreground" />
        </summary>
        <div data-draft-editor />
      </details>
      <Button data-action="discard" className="absolute right-0 top-0" type="button" variant="ghost" size="icon-sm"
        aria-label="Eliminar borrador" title="Eliminar borrador">
        <Trash2Icon aria-hidden="true" />
      </Button>
    </div>
  );
}

function DraftControls({ draft, commentLimit, preview }) {
  const textareaId = 'comment-' + draft.id;
  return (
    <div className="mt-3 flex flex-col gap-3">
      <p data-draft-destination hidden={!draft.destination} className="text-sm text-muted-foreground">
        {draft.destination && 'Destino del guardado pendiente · ' + draft.destination.name}
      </p>
      <Button data-action="expand" type="button" variant="ghost" className="h-auto self-start p-0" aria-label="Ampliar captura"><img className="max-h-60 max-w-full self-start rounded-md border" src={preview} alt="Miniatura del borrador" /></Button>
      <FieldGroup>
        <Field className="gap-2">
          <FieldLabel htmlFor={textareaId}>Comentario</FieldLabel>
          <Textarea id={textareaId} maxLength={commentLimit} rows={3} defaultValue={draft.comment} />
        </Field>
      </FieldGroup>
      <ClassificationFields prefix={'draft-' + draft.id} />
      <div className="flex flex-wrap gap-2">
        <Button data-action="save" type="button" size="sm">Guardar reporte</Button>
        <Button data-action="grant" type="button" size="sm" variant="outline">Autorizar carpeta</Button>
      </div>
      <div className="notice" data-draft-notice />
    </div>
  );
}

function mount(container, component) {
  const root = createRoot(container);
  flushSync(() => root.render(component));
  return () => root.unmount();
}

export function mountExports() {
  return mount(document.querySelector('#app'), <SettingsShell page="exports.html">
    <div id="state" role="status" /><Button id="grant" hidden>Autorizar lectura de reportes</Button>
    <div id="history" />
    <dialog id="classification-dialog" aria-labelledby="classification-title">
      <form className="export-layout" id="classification-form">
        <h2 id="classification-title" className="font-semibold">Clasificar reporte</h2>
        <p id="classification-comment" className="text-sm text-muted-foreground" />
        <ClassificationFields prefix="edit" />
        <div id="classification-notice" />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" id="classification-cancel">Cancelar</Button>
          <Button type="submit">Guardar cambios</Button>
        </div>
      </form>
    </dialog>
  </SettingsShell>);
}

export function mountOptions() {
  mount(document.querySelector('#app'), <OptionsView />);
  const root = createRoot(document.querySelector('#status-settings'));
  return (project, onChange) => flushSync(() => root.render(
    <StatusSettings key={project?.id || 'new'} project={project} onChange={onChange} />
  ));
}

export function mountDrafts(onDelete) {
  const deleteControl = createRef();
  mount(document.querySelector('#app'), <DraftsView deleteControl={deleteControl} onDelete={onDelete} />);
  return request => deleteControl.current(request);
}

export function mountDraftRow(container, draft) {
  return mount(container, <DraftRow draft={draft} />);
}

export function mountDraftControls(container, draft, commentLimit, preview) {
  return mount(container, <DraftControls draft={draft} commentLimit={commentLimit} preview={preview} />);
}
