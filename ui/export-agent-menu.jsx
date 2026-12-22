import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Select } from 'radix-ui';
import { Check, ChevronDown } from 'lucide-react';
import { Button } from './components/button';
import { agentIcons } from './agent-icons';
import { agents } from './export-agents';

function AgentMenu({ select }) {
  const [value, setValue] = useState(select.value);
  useEffect(() => {
    const sync = () => setValue(select.value);
    select.addEventListener('change', sync);
    return () => select.removeEventListener('change', sync);
  }, [select]);
  const Icon = agentIcons[value];
  return <Select.Root value={value} onValueChange={next => {
    setValue(next);
    select.value = next;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }}>
    <Select.Trigger asChild>
      <Button id="export-agent-trigger" type="button" variant="outline" className="export-select justify-between" aria-labelledby="export-agent-label">
        <span className="export-agent-value"><Icon aria-hidden="true" /><Select.Value>{agents[value]}</Select.Value></span>
        <Select.Icon asChild><ChevronDown className="export-chevron" aria-hidden="true" /></Select.Icon>
      </Button>
    </Select.Trigger>
    <Select.Portal container={select.closest('dialog')}>
      <Select.Content className="agent-menu" position="popper" sideOffset={5} align="start" collisionPadding={12}>
        <Select.Viewport>
          <Select.Group>
            {Object.entries(agents).map(([id, label]) => {
              const AgentIcon = agentIcons[id];
              return <Select.Item key={id} value={id} className="agent-option">
                <AgentIcon aria-hidden="true" />
                <Select.ItemText>{label}</Select.ItemText>
                <Select.ItemIndicator><Check aria-hidden="true" /></Select.ItemIndicator>
              </Select.Item>;
            })}
          </Select.Group>
        </Select.Viewport>
      </Select.Content>
    </Select.Portal>
  </Select.Root>;
}

export function mountAgentMenu(container, select) {
  const root = createRoot(container);
  flushSync(() => root.render(<AgentMenu select={select} />));
  return () => root.unmount();
}
