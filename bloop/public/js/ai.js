// Client for the local AI bridge (/api/ai streams plain text from the `claude` CLI).
export async function ask(kind, prompt, { model, onDelta, signal, image } = {}) {
  const res = await fetch('/api/ai', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, prompt, model, image }), signal });
  if (!res.ok) throw new Error(await res.text() || 'AI bridge error ' + res.status);
  const reader = res.body.getReader(), dec = new TextDecoder();
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = dec.decode(value, { stream: true });
    text += chunk;
    if (text.includes('[[bloop-reset]]')) text = text.split('[[bloop-reset]]').pop(); // drop chatter before a tool call
    onDelta?.(chunk, text);
  }
  const err = text.indexOf('[[bloop-error]]');
  if (err >= 0) throw new Error(text.slice(err + 16).trim() || 'the model failed');
  if (!text.trim()) throw new Error('the model returned nothing');
  return text;
}

/** Ask for a JSON object; tolerant of fences / stray prose. */
export async function askJSON(kind, prompt, opts) {
  const text = await ask(kind, prompt, opts);
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('no JSON in reply');
  return JSON.parse(text.slice(a, b + 1));
}

/** Parse an app reply: meta comment + HTML document. */
export function parseApp(text) {
  let html = text.trim().replace(/^```(?:html)?\s*/i, '').replace(/```\s*$/, '').trim();
  const meta = { title: 'Bubble', emoji: '🫧', hue: Math.floor(Math.random() * 360) };
  const m = html.match(/<!--\s*bloop\s+([^>]*?)-->/i);
  if (m) {
    for (const [, k, v] of m[1].matchAll(/(\w+)="([^"]*)"/g)) meta[k] = k === 'hue' ? (Number(v) || meta.hue) : v;
    html = html.replace(m[0], '').trim();
  }
  if (!/<(html|body|div|canvas|svg|main|style|script)[\s>]/i.test(html)) throw new Error('the model did not return an app');
  return { ...meta, html };
}
