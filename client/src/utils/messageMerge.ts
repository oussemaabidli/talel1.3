import type { Message } from '../types';

/** Merge a server history snapshot with messages already added locally, once per message ID. */
export function mergeMessages(existing: Message[], incoming: Message[]): Message[] {
  const byId = new Map<string, { message: Message; position: number }>();
  let position = 0;
  for (const message of existing) byId.set(message.id, { message, position: position++ });
  for (const message of incoming) {
    const previous = byId.get(message.id);
    byId.set(message.id, { message, position: previous?.position ?? position++ });
  }
  return [...byId.values()]
    .sort((a, b) => {
      const timeDifference = Date.parse(a.message.timestamp) - Date.parse(b.message.timestamp);
      return Number.isFinite(timeDifference) && timeDifference !== 0 ? timeDifference : a.position - b.position;
    })
    .map(({ message }) => message);
}
