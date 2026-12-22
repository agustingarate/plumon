import { getSetting, putSetting, withFolderLock, REPORT_ID } from './db.js';
import { sessionFolderName } from './names.js';
import { zonedDate } from './report.js';

import { changeStatus } from './classification.js';

const PROJECT_NAME_LIMIT = 80;

export function webOrigin(value) {
  const url = new URL(value.trim());
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Ingresá una URL http:// o https:// por línea.');
  }
  return url.origin;
}

export function projectFields(name, webs) {
  const origins = [...new Set(webs.split(/\s+/u).filter(Boolean).map(value => {
    try { return webOrigin(value); } catch { throw new Error('Ingresá una URL http:// o https:// por línea.'); }
  }))];
  if (!origins.length || origins.length > 50) throw new Error('Ingresá entre 1 y 50 webs para el proyecto.');
  const title = name.trim() || new URL(origins[0]).host;
  if (title.length > PROJECT_NAME_LIMIT) throw new Error('El nombre admite hasta 80 caracteres.');
  return { name: title, origins };
}

export const listProjects = async () => await getSetting('projects') ?? [];

export function forWeb(projects, origin) {
  return projects.find(project => project.origins.includes(origin));
}

export function publicProject(project) {
  if (!project) return null;
  return {
    name: project.name,
    folder: project.destination?.name,
    classificationOptions: project.classificationOptions,
    session: project.session ?? null,
    sessionEndedAt: project.sessionEndedAt ?? null,
  };
}

export function updateProject(id, fields, destination) {
  return withFolderLock(async () => {
    const projects = await listProjects();
    const current = projects.find(project => project.id === id);
    if (id && !current) throw new Error('El proyecto ya no está disponible.');
    const conflict = projects.find(project =>
      project.id !== id && project.origins.some(origin => fields.origins.includes(origin)));
    if (conflict) throw new Error('Una de esas webs ya pertenece a ' + conflict.name + '.');
    const result = { ...current, ...fields, id: current?.id ?? crypto.randomUUID() };
    if (destination) {
      result.destination = destination;
      delete result.folderLink;
      delete result.destinationPath;
      if (current?.destination) finishSession(result);
    }
    await putSetting('projects', [...projects.filter(project => project.id !== result.id), result]);
    return result;
  });
}

export function updateProjectStatus(id, change) {
  return withFolderLock(async () => {
    const projects = await listProjects();
    const project = projects.find(item => item.id === id);
    if (!project) throw new Error('El proyecto ya no está disponible.');
    Object.assign(project, changeStatus(project, change));
    await putSetting('projects', projects);
    return project;
  });
}

function finishSession(project) {
  if (project.session) {
    project.sessionEndedAt = zonedDate();
    project.session = null;
  }
}

export function closeSession(origin, sessionId) {
  return withFolderLock(async () => {
    const projects = await listProjects();
    const project = forWeb(projects, origin);
    if (project?.session?.id === sessionId && REPORT_ID.test(String(sessionId))) {
      finishSession(project);
      await putSetting('projects', projects);
    }
    return publicProject(project);
  });
}

async function ensureSession(origin, explicitStart) {
  const projects = await listProjects();
  let project = forWeb(projects, origin);
  if (!project && explicitStart) {
    project = { id: crypto.randomUUID(), name: new URL(origin).host.slice(0, PROJECT_NAME_LIMIT), origins: [origin] };
    projects.push(project);
  }
  if (!project || project.session || (!explicitStart && !project.destination)) return project;
  const id = crypto.randomUUID();
  const startedAt = zonedDate();
  project.session = { id, startedAt, directory: sessionFolderName(startedAt, id) };
  await putSetting('projects', projects);
  return project;
}

// The caller holds the folder lock shared by configuration, session changes and report writes.
export const sessionForSave = origin => ensureSession(origin, false);

export function startSession(origin) {
  return withFolderLock(async () => publicProject(await ensureSession(origin, true)));
}
