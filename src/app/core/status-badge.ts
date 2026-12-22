// Icon and colour for an order or enquiry status chip. Every icon here must also be registered in
// app.component.ts.
export type StatusTone = 'blue' | 'green' | 'amber' | 'red' | 'grey';

const STATUS_BADGES: Array<[keyword: string, icon: string, tone: StatusTone]> = [
  ['out for deliver', 'car-outline', 'blue'],
  ['deliver', 'checkmark-circle-outline', 'green'],
  ['placed', 'bag-check-outline', 'blue'],
  ['transit', 'car-outline', 'blue'],
  ['ship', 'car-outline', 'blue'],
  ['sail', 'boat-outline', 'blue'],
  ['depart', 'boat-outline', 'blue'],
  ['arriv', 'location-outline', 'blue'],
  ['customs', 'shield-checkmark-outline', 'amber'],
  ['stuff', 'cube-outline', 'amber'],
  ['book', 'calendar-outline', 'blue'],
  ['dispatch', 'car-outline', 'blue'],
  ['process', 'settings-outline', 'amber'],
  ['cancel', 'close-circle-outline', 'red'],
  ['reject', 'close-circle-outline', 'red'],
  ['quote', 'document-text-outline', 'blue'],
  ['respond', 'chatbubble-ellipses-outline', 'blue'],
  ['resolve', 'checkmark-circle-outline', 'green'],
  ['close', 'checkmark-circle-outline', 'green'],
  ['submit', 'time-outline', 'amber'],
  ['pending', 'time-outline', 'amber'],
  ['open', 'time-outline', 'amber']
];

export function statusBadge(status?: string | null): { icon: string; tone: StatusTone } {
  const value = (status || '').toLowerCase();
  const match = STATUS_BADGES.find(([keyword]) => value.includes(keyword));
  return match ? { icon: match[1], tone: match[2] } : { icon: 'ellipse-outline', tone: 'grey' };
}
