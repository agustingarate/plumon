export const markColors = [
  { name: 'Rosa', value: '#ed2c66' },
  { name: 'Ámbar', value: '#b66b09' },
  { name: 'Verde', value: '#128568' },
  { name: 'Azul', value: '#2873d3' },
  { name: 'Violeta', value: '#8852c7' },
];

export function markColor(value) {
  return markColors.find(color => color.value === value)?.value ?? markColors[0].value;
}
