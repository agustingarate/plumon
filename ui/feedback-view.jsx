import { renderToStaticMarkup } from 'react-dom/server';
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from './components/alert';
import { Button } from './components/button';

export const noticeMarkup = Object.fromEntries(
  Object.entries({ info: Info, success: CircleCheck, error: CircleAlert }).map(([kind, Icon]) => [
    kind,
    renderToStaticMarkup(
      <Alert className="feedback-alert" variant={kind === 'error' ? 'destructive' : 'default'}
        role={kind === 'error' ? 'alert' : 'status'} data-kind={kind}>
        <Icon aria-hidden="true" />
        <AlertTitle className="line-clamp-none" />
        <AlertDescription />
        <Button type="button" size="icon-sm" variant="ghost" data-dismiss-notice aria-label="Cerrar aviso">
          <X aria-hidden="true" />
        </Button>
      </Alert>
    ),
  ]),
);
