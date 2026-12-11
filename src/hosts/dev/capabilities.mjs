// Local development: the web host, with every view built and the desktop's
// capabilities stubbed, so any view opens with `npm run build:dev` and
// `THEADOC_TARGET=dev npm start`. A local model is whatever Ollama serves.
// See src/hosts/README.md.
export const host = 'dev';

/** @type {{ localLLM: boolean, fs: boolean }} */
export const capabilities = { localLLM: true, fs: true };

/** The local model: Ollama's chat endpoint, for flows that need `localLLM`. */
export async function chat(messages, { model = 'llama3.2' } = {}) {
  const response = await fetch('http://127.0.0.1:11434/api/chat', {
    method: 'POST', body: JSON.stringify({ model, messages, stream: false }),
  });
  if (!response.ok) throw new Error(`Ollama answered ${response.status}`);
  return (await response.json()).message.content;
}
