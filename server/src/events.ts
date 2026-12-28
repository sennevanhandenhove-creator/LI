import { EventEmitter } from 'node:events';

export const bus = new EventEmitter();
bus.setMaxListeners(200);

export type BusEvent =
  | { type: 'alert.created'; alert: { id: string; number: number; title: string; severity: string; category: string } }
  | { type: 'collector.run'; sourceId: string; status: string; created: number }
  | { type: 'alert.updated'; id: string; status: string };

export function publish(ev: BusEvent) {
  bus.emit('event', ev);
}
