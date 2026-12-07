import { useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { projectChoices, reportFields, statusAppearance } from '../extension/classification';
import { Button } from './components/button';
import { Input } from './components/input';
import { StatusChip } from './status-chip';

function ColorInput({ label, value, onChange }) {
  return <input type="color" className="status-swatch" aria-label={label} title={label}
    value={value} onChange={event => onChange(event.currentTarget.value)} />;
}

function StatusGroup({ field, names, colors, onChange, busy }) {
  const { key, label } = field;
  const [name, setName] = useState('');
  const [color, setColor] = useState(statusAppearance(key, '').color);
  const [error, setError] = useState('');
  const input = useRef(null);
  async function change(action, value, nextColor) {
    setError('');
    try {
      await onChange({ key, action, name: value, color: nextColor });
      if (action === 'add') setName('');
      if (action !== 'color') requestAnimationFrame(() => input.current?.focus());
    } catch (reason) { setError(reason.message); }
  }
  return <fieldset className="status-group" disabled={busy}>
    <legend>{label}</legend>
    <form className="status-add" onSubmit={event => {
      event.preventDefault();
      if (name.trim()) void change('add', name.trim(), color);
    }}>
      <ColorInput label={'Color del nuevo estado de ' + label} value={color} onChange={setColor} />
      <Input id={'new-' + key} ref={input} value={name} maxLength={80} placeholder="Nuevo estado"
        aria-label={'Nombre del nuevo estado de ' + label} aria-invalid={!!error}
        aria-describedby={error ? 'error-' + key : undefined}
        onChange={event => { setName(event.target.value); setError(''); }} />
      <Button type="submit" variant="outline" size="icon-sm" disabled={!name.trim()}
        aria-label={'Agregar estado de ' + label} title="Agregar estado"><Plus aria-hidden="true" /></Button>
    </form>
    {error && <p className="text-sm text-destructive" role="alert" id={'error-' + key}>{error}</p>}
    <ul className="status-options">
      {names.map(value => {
        const appearance = statusAppearance(key, value, colors?.[value]);
        return <li key={value}>
          <StatusChip label={label} name={value} {...appearance} />
          <ColorInput label={'Color de ' + value} value={appearance.color} onChange={next => change('color', value, next)} />
          <Button type="button" size="icon-xs" variant="ghost" aria-label={'Eliminar ' + value} title={'Eliminar ' + value}
            onClick={() => change('remove', value)}><X aria-hidden="true" /></Button>
        </li>;
      })}
    </ul>
  </fieldset>;
}

export function StatusSettings({ project, onChange }) {
  const names = projectChoices(project);
  const [busy, setBusy] = useState(false);
  async function save(change) {
    setBusy(true);
    try { await onChange(change); } finally { setBusy(false); }
  }
  return <>
    {!project?.id && <p className="mb-3 text-sm text-muted-foreground">Los estados se guardan al crear el proyecto.</p>}
    <div className="status-groups">
      {reportFields.map(field => <StatusGroup key={field.key} field={field} names={names[field.key]}
        colors={project?.classificationColors?.[field.key]} busy={busy} onChange={save} />)}
    </div>
  </>;
}
