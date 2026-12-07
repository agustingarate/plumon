import { useState } from 'react';
import { ScanEye, Settings2, ClipboardList, FilePenLine, FolderOpen } from 'lucide-react';
import { SidebarProvider, Sidebar, SidebarHeader, SidebarContent, SidebarMenu, SidebarMenuItem, SidebarMenuButton, SidebarInset, SidebarTrigger } from './components/sidebar';
import { NativeSelect } from './components/native-select';
import { TooltipProvider } from './components/tooltip';


const pages = [
  { href: 'options.html', title: 'Configuración', Icon: Settings2 },
  { href: 'exports.html', title: 'Reportes', Icon: ClipboardList },
  { href: 'drafts.html', title: 'Borradores', Icon: FilePenLine },
];

export function SettingsShell({ page, children }) {
  const [expanded, setExpanded] = useState(() => localStorage.getItem('feedback-sidebar') !== 'collapsed');
  function changeSidebar(open) {
    setExpanded(open);
    localStorage.setItem('feedback-sidebar', open ? 'expanded' : 'collapsed');
  }
  const current = pages.find(item => item.href === page);
  function keepProject(event) {
    const project = document.querySelector('#project-select').value;
    event.currentTarget.href = event.currentTarget.dataset.page +
      (project ? '?project=' + encodeURIComponent(project) : '');
  }
  return <TooltipProvider><SidebarProvider open={expanded} onOpenChange={changeSidebar} style={{ '--sidebar-width': '14rem' }}>
    <Sidebar collapsible="icon">
      <SidebarHeader className="h-16 justify-center border-b px-3">
        <div className="flex items-center gap-3 overflow-hidden whitespace-nowrap font-semibold">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground"><ScanEye size={18} /></span>
          <span className="group-data-[collapsible=icon]:hidden">Feedback visual</span>
        </div>
      </SidebarHeader>
      <SidebarContent className="p-2"><nav aria-label="Secciones"><SidebarMenu>
        {pages.map(({ href, title, Icon }) => <SidebarMenuItem key={href}><SidebarMenuButton asChild isActive={page === href} tooltip={title}>
          <a href={href} data-page={href} onClick={keepProject} aria-current={page === href ? 'page' : undefined}><Icon /><span>{title}</span></a>
        </SidebarMenuButton></SidebarMenuItem>)}
      </SidebarMenu></nav></SidebarContent>
    </Sidebar>
    <SidebarInset className="min-w-0">
      <header className="shell-header">
        <SidebarTrigger aria-label="Alternar menú" title="Alternar menú" />
        <h1>{current.title}</h1>
        <div className="shell-project">
          <NativeSelect id="project-select" aria-label="Proyecto de Feedback visual" />
          <FolderOpen size={16} aria-hidden="true" />
        </div>
      </header>
      <div className="shell-content">{children}</div>
    </SidebarInset>
  </SidebarProvider></TooltipProvider>;
}
