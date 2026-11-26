let geistAvailable;

function loadGeist() {
  geistAvailable ??= (async () => {
    if (!globalThis.fonts) return false;
    const response = await fetch(chrome.runtime.getURL('assets/geist.woff2'));
    if (!response.ok) return false;
    const face = new FontFace('Geist', await response.arrayBuffer(), { weight: '100 900' });
    globalThis.fonts.add(await face.load());
    return true;
  })().catch(() => false);
  return geistAvailable;
}

function wrap(ctx, text, width) {
  const lines = [];
  for (const paragraph of text.replace(/\r\n?/g, '\n').split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/u).filter(Boolean)) {
      if (ctx.measureText(line ? line + ' ' + word : word).width <= width) {
        line = line ? line + ' ' + word : word;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      for (const { segment } of new Intl.Segmenter().segment(word)) {
        if (line && ctx.measureText(line + segment).width > width) {
          lines.push(line);
          line = '';
        }
        line += segment;
      }
    }
    lines.push(line);
  }
  return lines;
}

export async function imageWithComment(capture, text, previewWidth) {
  const comment = text.trim();
  const bitmap = await createImageBitmap(capture);
  try {
    const width = Math.max(280, bitmap.width);
    const unit = Math.min(2, Math.max(1, width / 850));
    const pad = Math.round(16 * unit);
    const size = Math.round(16 * unit);
    const lineHeight = Math.round(size * 1.4);
    const headingSize = Math.round(12 * unit);
    const family = comment && await loadGeist() ? 'Geist, system-ui, sans-serif' : 'system-ui, sans-serif';
    const font = size + 'px ' + family;
    const measure = new OffscreenCanvas(1, 1).getContext('2d');
    measure.font = font;
    const lines = comment ? wrap(measure, comment, width - 2 * pad) : [];
    const footer = comment ? 3 * pad + headingSize + lines.length * lineHeight : 0;
    const height = bitmap.height + footer;
    const scale = previewWidth ? Math.min(1, previewWidth / width, 1500 / height) : 1;
    if (!previewWidth && (width > 16384 || height > 16384 || width * height > 64_000_000)) {
      throw Object.assign(new Error('La captura con el comentario es demasiado grande. Reducí la ventana o el comentario.'), { name: 'ImageTooLargeError' });
    }
    const canvas = new OffscreenCanvas(Math.round(width * scale), Math.round(height * scale));
    const context = canvas.getContext('2d', { alpha: false });
    context.scale(scale, scale);
    context.fillStyle = '#fafafa';
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0);
    if (comment) {
      const top = bitmap.height;
      context.fillStyle = '#262626';
      context.fillRect(0, top, width, Math.max(2, Math.round(2 * unit)));
      context.textBaseline = 'top';
      context.font = '600 ' + headingSize + 'px ' + family;
      context.fillText('Comentario', pad, top + pad);
      context.font = font;
      context.fillStyle = '#171717';
      lines.forEach((line, index) => context.fillText(line, pad, top + 2 * pad + headingSize + index * lineHeight));
    }
    return {
      blob: await canvas.convertToBlob({ type: 'image/png' }),
      png: { width: canvas.width, height: canvas.height },
      viewportPng: { width: bitmap.width, height: bitmap.height },
      commentArea: { x: 0, y: bitmap.height, width, height: footer },
    };
  } finally {
    bitmap.close();
  }
}

export async function previewDataUrl(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 32768) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
  }
  return 'data:image/png;base64,' + btoa(binary);
}
