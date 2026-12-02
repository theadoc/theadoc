import { escapeHTML } from './learning-pages.mjs';

// JSON inside <script> must not close the element.
const scriptJSON = value => JSON.stringify(value).replace(/</g, '\\u003c');

/**
 * A view as one self-contained HTML document. Everything it needs is inline,
 * apart from dataset packs it may fetch from `connect` origins.
 */
export function activityFrame({
  title, common, libraryStyles = '', styles, markup, code, sizing, media, modelTextures, images, instructionImages, context, packs = [], connect = [],
}) {
  const imageSources = [...(images || modelTextures ? ['blob:'] : []), ...(instructionImages ? ['data:'] : [])];
  const policy = [
    "default-src 'none'", "script-src 'unsafe-inline'", "style-src 'unsafe-inline'",
    ...(libraryStyles ? ['font-src data:'] : []),
    ...(media ? ['media-src blob:'] : []),
    ...(imageSources.length ? [`img-src ${imageSources.join(' ')}`] : []),
    ...(connect.length || modelTextures
      ? [`connect-src ${[...connect, ...(modelTextures ? ['blob:'] : [])].join(' ')}`]
      : []),
    "form-action 'none'", "base-uri 'none'",
  ].join('; ');
  const data = [
    context ? `<script type="application/json" id="theadoc-view">${scriptJSON(context)}</script>` : '',
    ...packs.map(({ id, base64 }) => `<script type="application/octet-stream" id="${escapeHTML(id)}">${base64}</script>`),
  ].join('\n');
  const measure = sizing === 'viewport' ? '' : `<script>
if (parent !== window) {
  function report() {
    parent.postMessage({ type: 'height', value: document.body.getBoundingClientRect().height }, '*');
  }
  new ResizeObserver(report).observe(document.body, { box: 'border-box' });
  addEventListener('message', ({ source, data }) => {
    if (source === parent && data?.type === 'measure-height') report();
  });
}
</script>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${escapeHTML(policy)}">
<title>${escapeHTML(title)}</title><style>${libraryStyles}\n${common}\n${styles}</style></head>
<body${sizing === 'viewport' ? '' : ' data-vizint-content'}>${markup}${data}${measure}<script>${code.replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
}
