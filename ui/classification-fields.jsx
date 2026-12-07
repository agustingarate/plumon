import { reportFields } from '../extension/classification';
import { Field, FieldGroup, FieldLabel } from './components/field';
import { NativeSelect } from './components/native-select';

export function ClassificationFields({ prefix }) {
  return <FieldGroup className="classification-fields">
    {reportFields.map(({ key, label }) => <Field key={key} className="min-w-0 gap-1">
      <FieldLabel htmlFor={prefix + '-' + key}>{label}</FieldLabel>
      <NativeSelect size="sm" id={prefix + '-' + key} data-classification={key} />
    </Field>)}
  </FieldGroup>;
}
