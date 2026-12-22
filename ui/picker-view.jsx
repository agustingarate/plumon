import { ClassificationFields } from './classification-fields';
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { CheckIcon, GripVerticalIcon, MousePointer2Icon, ScanIcon, SettingsIcon, TextCursorIcon, XIcon } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from './components/badge';
import { Button } from './components/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from './components/card';
import { Field, FieldGroup, FieldLabel } from './components/field';
import { Separator } from './components/separator';
import { Toaster } from './components/sonner';
import { Textarea } from './components/textarea';
import { ToggleGroup, ToggleGroupItem } from './components/toggle-group';
import { markColors } from './mark-colors';

function SelectionModes({ initialMode, onModeChange }) {
  const [mode, setMode] = useState(initialMode);

  return (
    <ToggleGroup
      id="mode-switch"
      className="w-fit max-w-full flex-wrap"
      type="single"
      value={mode}
      onValueChange={next => {
        if (!next) return;
        setMode(next);
        onModeChange(next);
      }}
      variant="outline"
      size="sm"
      aria-label="Tipo de selección"
    >
      <ToggleGroupItem value="dom" title="Hacé clic sobre el elemento que querés marcar."><MousePointer2Icon data-icon="inline-start" aria-hidden="true" />Elemento</ToggleGroupItem>
      <ToggleGroupItem value="text" title="Arrastrá desde el inicio hasta el final de la cita."><TextCursorIcon data-icon="inline-start" aria-hidden="true" />Texto</ToggleGroupItem>
      <ToggleGroupItem value="area" title="Arrastrá de una esquina a la otra para definir el área."><ScanIcon data-icon="inline-start" aria-hidden="true" />Área libre</ToggleGroupItem>
    </ToggleGroup>
  );
}

function MarkPalette({ initialColor, onColorChange }) {
  const [selected, setSelected] = useState(initialColor);
  return <div className="flex flex-wrap items-center justify-between gap-1">
    <span id="palette-label" className="text-xs text-muted-foreground">Próxima marca</span>
    <ToggleGroup type="single" spacing={1} value={selected} aria-labelledby="palette-label"
      onValueChange={value => {
        if (!value) return;
        setSelected(value);
        onColorChange(value);
      }}>
      {markColors.map(({ name, value }) => <ToggleGroupItem key={value} value={value}
        className="swatch" style={{ '--swatch': value }} title={name} aria-label={name}>
        <span>{selected === value && <CheckIcon aria-hidden="true" strokeWidth={3} />}</span>
      </ToggleGroupItem>)}
    </ToggleGroup>
  </div>;
}

function PickerView({ initialMode, initialColor, paused, onModeChange, onColorChange }) {
  return (
    <Card className="panel gap-3 py-3 shadow-lg" role="region" aria-label="Plumon">
      <CardHeader id="panel-head" className="panel-head flex items-center gap-2 px-3">
        <div className="grip text-muted-foreground" tabIndex={0} role="group" title="Arrastrar panel"
          aria-label="Arrastrá el panel o movelo con las flechas">
          <GripVerticalIcon aria-hidden="true" />
        </div>
        <CardTitle id="panel-heading" role="heading" aria-level={2} className="min-w-0 flex-1 text-sm">Marcar página</CardTitle>
        <Button id="panel-options" type="button" variant="ghost" size="icon-sm"
          title="Configuración" aria-label="Abrir configuración">
          <SettingsIcon aria-hidden="true" />
        </Button>
        <Button id="panel-close" type="button" variant="ghost" size="icon-sm" title="Cerrar panel" aria-label="Cerrar panel"><XIcon aria-hidden="true" /></Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 px-3">
        <label id="report-mode-row" className="flex cursor-pointer items-center justify-between gap-2 text-sm font-medium">
          Modo reporte
          <input id="report-mode" type="checkbox" role="switch" defaultChecked={!paused} />
        </label>
        <div id="selection-tools" className="flex flex-col gap-2">
          <SelectionModes initialMode={initialMode} onModeChange={onModeChange} />
          <MarkPalette initialColor={initialColor} onColorChange={onColorChange} />
        </div>
        <p id="panel-hint" className="hint text-sm text-muted-foreground" role="status" />
        <div id="panel-history" />
        <div id="panel-editor" className="flex flex-col gap-3" hidden>
          <Button id="panel-expand" type="button" variant="ghost" className="h-auto p-0" aria-label="Ampliar captura"><canvas id="panel-preview" className="rounded-md border bg-muted" role="img"
            aria-label="Vista previa del PNG con la marca y el comentario" /></Button>
          <FieldGroup>
            <Field className="gap-2">
              <FieldLabel htmlFor="feedback-comment">Comentario</FieldLabel>
              <Textarea id="feedback-comment" maxLength={4000} rows={3} />
            </Field>
          </FieldGroup>
          <ClassificationFields prefix="picker" />
          <div className="flex flex-wrap items-center gap-2">
            <Button id="panel-save" type="button" size="sm" disabled>Guardar reporte</Button>
            <Button id="panel-share" type="button" variant="outline" size="sm" disabled>Guardar y compartir</Button>
            <Button id="panel-discard" type="button" variant="ghost" size="sm">Descartar</Button>
          </div>
        </div>
        <div id="panel-error" />
      </CardContent>
      <CardFooter id="panel-project" className="flex-col items-stretch gap-2 px-3" hidden>
        <Separator />
        <div className="flex items-center justify-between gap-2">
          <div className="grid min-w-0 gap-1">
            <span id="panel-project-name" className="truncate text-xs text-muted-foreground" />
            <Badge id="panel-session-status" variant="outline" role="status" />
          </div>
          <Button id="panel-session-action" type="button" size="sm" variant="outline" hidden>Activar sesión</Button>
        </div>
        <p id="panel-project-folder" className="text-xs text-muted-foreground" hidden>Elegí una carpeta en Configuración para guardar los reportes.</p>
      </CardFooter>
    </Card>
  );
}

export function mountPickerView(container, props) {
  const root = createRoot(container);
  flushSync(() => root.render(
    <>
      <PickerView {...props} />
      <Toaster theme="light" position="bottom-right" duration={4000} visibleToasts={1} richColors
        hotkey={[]} customAriaLabel="Notificaciones de Plumon" dir="ltr" />
    </>,
  ));
  return {
    notifySaved: path => toast.success('Reporte guardado', { description: path }),
    unmount() {
      root.unmount();
      toast.dismiss();
    },
  };
}
