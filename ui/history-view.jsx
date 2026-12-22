import { createRoot } from 'react-dom/client';
import { useEffect, useRef, useState } from 'react';
import { EyeIcon, EyeOffIcon, XIcon } from 'lucide-react';
import { Button } from './components/button';
import { Alert, AlertTitle, AlertDescription } from './components/alert';
import { StatusChip } from './status-chip';
import { notice } from '../extension/feedback.js';
import { ExportButton } from './export-view';

function HistoryError({ title, description }) {
  const feedback = useRef(null);
  useEffect(() => {
    notice(feedback.current, title, { kind: 'error', description });
  }, [title, description]);
  return <div ref={feedback} className="history-error" />;
}

function OriginalCapture({ report, getImage }) {
  const [state, setState] = useState('closed');
  const [image, setImage] = useState(null);
  const canvas = useRef(null);
  useEffect(() => () => image?.close(), [image]);
  useEffect(() => {
    if (state === 'open' && image && canvas.current) {
      canvas.current.width = image.width;
      canvas.current.height = image.height;
      canvas.current.getContext('2d').drawImage(image, 0, 0);
    }
  }, [state, image]);
  async function toggle() {
    if (state === 'open') return setState('closed');
    if (image) return setState('open');
    setState('loading');
    try {
      const url = await getImage(report);
      const bytes = Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), c => c.charCodeAt(0));
      setImage(await createImageBitmap(new Blob([bytes], { type: 'image/png' })));
      setState('open');
    } catch { setState('error'); }
  }
  return <>
    <Button variant="link" size="xs" disabled={state === 'loading'} onClick={toggle}>
      {{ closed: 'Ver captura original', open: 'Ocultar captura', loading: 'Cargando captura…', error: 'Reintentar captura' }[state]}
    </Button>
    <HistoryError title={state === 'error' ? 'Captura no disponible' : ''} description="No se pudo leer el PNG de la carpeta." />
    {state === 'open' && <canvas ref={canvas} role="img" aria-label="Captura original con la selección y el comentario" />}
  </>;
}

function Comments({ reports, original, actions }) {
  return <ul className="history-comments">
    {reports.map(report => <li key={report.id}>
      <p className="report-comment">{report.comment}</p>
      {report.chips?.length > 0 && <div className="report-chips">
        {report.chips.map(({ key, ...chip }) => <StatusChip key={key} {...chip} />)}
      </div>}
      <ExportButton label="Compartir reporte" onClick={event => actions.share(report, event.currentTarget)} />
      {original && <OriginalCapture report={report} getImage={actions.getImage} />}
    </li>)}
  </ul>;
}

function History({ count, shown, active, duplicate, missing, error, actions }) {
  return <>
    <HistoryError title={error ? 'Reportes anteriores no disponibles' : ''} description={error} />
    {!error && count > 0 && <HistoryReports {...{count, shown, active, duplicate, missing, actions}} />}
  </>;
}

function HistoryReports({ count, shown, active, duplicate, missing, actions }) {
  return <div className="flex flex-col gap-2">
    <div className="flex flex-wrap items-center justify-between gap-1">
      <span className="text-xs text-muted-foreground">{count} {count === 1 ? 'reporte en esta pantalla' : 'reportes en esta pantalla'}</span>
      <Button variant="ghost" size="icon-sm" onClick={actions.toggle}
        title={shown ? 'Ocultar marcas' : 'Mostrar marcas'} aria-label={shown ? 'Ocultar marcas' : 'Mostrar marcas'}>
        {shown ? <EyeIcon aria-hidden="true" /> : <EyeOffIcon aria-hidden="true" />}
      </Button>
    </div>
    {active.length > 0 && <Alert role="region" aria-label="Comentarios anteriores">
      <AlertTitle className="flex items-center justify-between gap-2">
        {duplicate ? 'Esta selección ya tiene reportes' : active.length === 1 ? 'Reporte anterior' : 'Reportes anteriores'}
        {!duplicate && <Button variant="ghost" size="icon-xs" title="Cerrar detalle" aria-label="Cerrar detalle" onClick={actions.close}>
          <XIcon aria-hidden="true" />
        </Button>}
      </AlertTitle>
      <AlertDescription>
        <Comments reports={active} actions={actions} />
        {duplicate && <div className="flex flex-wrap gap-1">
          <Button variant="outline" size="xs" onClick={actions.close}>Volver</Button>
          <Button size="xs" onClick={actions.continue}>Crear otro reporte</Button>
        </div>}
      </AlertDescription>
    </Alert>}
    {missing.length > 0 && <details className="history-missing">
      <summary>{missing.length === 1 ? '1 reporte sin ubicación' : missing.length + ' reportes sin ubicación'}</summary>
      <Comments original reports={missing} actions={actions} />
    </details>}
  </div>;
}

export function mountHistory(container) {
  const root = createRoot(container);
  return { render: props => root.render(<History {...props} />), unmount: () => root.unmount() };
}
