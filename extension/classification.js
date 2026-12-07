export const reportFields = [
  { key: 'source', label: 'Área de resolución', defaults: ['Diseño (Figma)', 'Desarrollo'] },
  { key: 'priority', label: 'Prioridad', defaults: ['Alta', 'Media', 'Baja'] },
  { key: 'issueType', label: 'Tipo de issue', defaults: ['Quality review', 'Change request'] },
];

export function projectChoices(project) {
  return Object.fromEntries(reportFields.map(({ key, defaults }) =>
    [key, project?.classificationOptions?.[key] ?? defaults]));
}

export function classificationLines(report) {
  return reportFields.filter(({ key }) => typeof report.classification?.[key] === 'string' && report.classification[key])
    .map(({ key, label }) => label + ' · ' + report.classification[key]);
}

const appearances = {
  source: {
    'Diseño (Figma)': ['pen', '#8054c5'], Desarrollo: ['code', '#3677c6'],
  },
  priority: {
    Alta: ['up', '#d44e45'], Media: ['equal', '#c88a19'], Baja: ['down', '#25936f'],
  },
  issueType: {
    'Quality review': ['checklist', '#218786'], 'Change request': ['changes', '#aa558b'],
  },
};
const fallback = { source: ['layers', '#646cc1'], priority: ['flag', '#b16838'], issueType: ['tag', '#447d88'] };

export function statusAppearance(key, name, color) {
  const [icon, defaultColor] = Object.hasOwn(appearances[key], name) ? appearances[key][name] : fallback[key];
  return { icon, color: typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color : defaultColor };
}

export function reportChips(report, project) {
  return reportFields.flatMap(({ key, label }) => {
    const name = report.classification?.[key];
    if (!name || typeof name !== 'string') return [];
    const color = project?.classificationColors?.[key]?.[name] ?? report.classificationColors?.[key];
    return [{ key, label, name, ...statusAppearance(key, name, color) }];
  });
}

export function reportColors(report, project) {
  return Object.fromEntries(reportChips(report, project).map(({ key, color }) => [key, color]));
}

// Keep colors for retired options so historical chips retain their appearance.
export function changeStatus(project, { key, name, color, action }) {
  const names = projectChoices(project)[key];
  const colors = project?.classificationColors || {};
  if (action === 'add' && names.some(value => value.toLocaleLowerCase('es') === name.toLocaleLowerCase('es'))) {
    throw new Error('Ya existe un estado con ese nombre.');
  }
  if (action === 'color' && !names.includes(name)) throw new Error('El estado ya se eliminó del proyecto.');
  let nextNames = names;
  if (action === 'add') nextNames = [...names, name];
  if (action === 'remove') nextNames = names.filter(value => value !== name);
  return {
    classificationOptions: { ...project?.classificationOptions, [key]: nextNames },
    classificationColors: action === 'remove' ? colors : {
      ...colors, [key]: { ...colors[key], [name]: statusAppearance(key, name, color).color },
    },
  };
}

export function classificationInputs(root) {
  return [...root.querySelectorAll('select[data-classification]')];
}

export function readClassification(root) {
  return Object.fromEntries(classificationInputs(root).filter(input => input.value)
    .map(input => [input.dataset.classification, input.value]));
}

export function fillClassification(root, choices, selected = {}) {
  for (const input of classificationInputs(root)) {
    const key = input.dataset.classification;
    const values = new Set(choices[key]);
    if (selected[key]) values.add(selected[key]);
    input.replaceChildren(new Option('Sin asignar', ''), ...Array.from(values, value => new Option(value, value)));
    input.value = selected[key] || '';
  }
}
