import { ArrowDown, ChevronsUp, CodeXml, Equal, Flag, GitPullRequest, Layers, ListChecks, PenTool, Tag } from 'lucide-react';
import { Badge } from './components/badge';

export const statusIcons = { pen: PenTool, code: CodeXml, up: ChevronsUp, equal: Equal, down: ArrowDown,
  checklist: ListChecks, changes: GitPullRequest, layers: Layers, flag: Flag, tag: Tag };

export function StatusChip({ label, name, color, icon }) {
  const Icon = statusIcons[icon];
  return <Badge variant="outline" className="status-chip" style={{ '--status-color': color }} title={label + ' · ' + name}>
    <Icon aria-hidden="true" /><span className="sr-only">{label} · </span><span>{name}</span>
  </Badge>;
}
