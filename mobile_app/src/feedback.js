const queue = [];
const listeners = new Set();

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const currentMessage = () => queue[0];

function enqueue(message) {
  queue.push(message);
  listeners.forEach(listener => listener());
}

export function dismissMessage(accepted = false) {
  const message = queue.shift();
  if (!message) return false;
  message.resolve?.(accepted);
  listeners.forEach(listener => listener());
  return true;
}

export function notify(text, kind = 'info') {
  enqueue({ text, kind });
}

export function ask(text, action) {
  return new Promise(resolve => enqueue({ text, action, resolve }));
}
