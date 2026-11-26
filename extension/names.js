import { REPORT_ID } from './db.js';

export const SESSION_FOLDER = /^sesion-\d{4}-\d{2}-\d{2}-\d{6}--[0-9a-f]{12}$/;
const NAMED_REPORT = /^[a-z0-9]+(?:-[a-z0-9]+)*--([0-9a-f]{12})$/;
export const shortId = id => id.replaceAll('-', '').slice(0, 12);

export function reportFolderName(comment, id) {
  const slug = comment.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 26).replace(/-+$/, '');
  return slug ? slug + '--' + shortId(id) : id;
}

export function isReportFolder(name) {
  return REPORT_ID.test(name) || (name.length <= 40 && NAMED_REPORT.test(name));
}

export function matchesReportFolder(name, id) {
  return REPORT_ID.test(id) && (name === id || (isReportFolder(name) && NAMED_REPORT.exec(name)?.[1] === shortId(id)));
}

export function sessionFolderName(date, id) {
  return 'sesion-' + date.iso.slice(0, 19).replace('T', '-').replaceAll(':', '') + '--' + shortId(id);
}
