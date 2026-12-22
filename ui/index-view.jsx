import { ExportButton, ExportDialog } from './export-view';
import { renderToStaticMarkup } from 'react-dom/server';
import { Eye } from 'lucide-react';
import { Button } from './components/button';
import { Field, FieldGroup, FieldLabel } from './components/field';
import { Input } from './components/input';
import { noticeMarkup } from './feedback-view';
import { ClassificationFields } from './classification-fields';
import { StatusChip, statusIcons } from './status-chip';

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

const exportButton = renderToStaticMarkup(<ExportButton scope="__SCOPE__" label="__LABEL__" />);
const exportDialog = renderToStaticMarkup(<ExportDialog />);
const classifyButton = renderToStaticMarkup(<Button type="button" data-classify="" variant="outline" size="sm">Clasificar</Button>);

const previewLabel = 'Ver captura en otra pestaña';
const previewProps = { variant: 'outline', size: 'icon-sm', title: previewLabel, 'aria-label': previewLabel, 'data-capture': '' };
const previewButton = renderToStaticMarkup(<Button type="button" {...previewProps}><Eye aria-hidden="true" /></Button>);
const previewLink = renderToStaticMarkup(
  <Button asChild {...previewProps}><a href="__CAPTURE__" target="_blank" rel="noopener"><Eye aria-hidden="true" /></a></Button>,
);

const chipTemplates = Object.fromEntries(Object.keys(statusIcons).map(icon => [icon, renderToStaticMarkup(
  <StatusChip label="__FIELD__" name="__VALUE__" color="#010203" icon={icon} />
)]));
process.stdout.write(JSON.stringify({ chipTemplates, classifyButton, search, link, exportButton, exportDialog, noticeMarkup, previewButton, previewLink }));
