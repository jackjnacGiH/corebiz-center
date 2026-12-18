export type OutboundReceiptStatus = 'pending' | 'sent' | 'read' | 'failed' | 'unsupported';

const READ_RECEIPT_CHANNELS = new Set(['messenger', 'livechat']);

/**
 * Resolve customer-facing delivery/read receipt status for an outbound message.
 * Note: LINE Messaging API does not emit customer read webhooks, so LINE stops
 * at `'sent'` (`✓ ส่งแล้ว`), whereas `'messenger'` and `'livechat'` advance to
 * `'read'` (`✓✓ อ่านแล้ว`) when `createdAt <= customerLastReadAt`.
 */
export function getOutboundReceiptStatus({
  channel,
  senderType,
  createdAt,
  metadata,
  customerLastReadAt,
}: {
  channel?: string | null;
  senderType: string;
  createdAt?: string | null;
  metadata?: Record<string, unknown> | null;
  customerLastReadAt?: string | null;
}): OutboundReceiptStatus | null {
  if (senderType === 'customer' || senderType === 'system') return null;

  const rawDelivery = typeof metadata?.outbound_delivery === 'string'
    ? metadata.outbound_delivery
    : metadata?.line_push_failed || metadata?.messenger_push_failed
      ? 'failed'
      : null;

  if (rawDelivery === 'failed' || rawDelivery === 'unsupported' || rawDelivery === 'pending') {
    return rawDelivery;
  }

  if (channel && READ_RECEIPT_CHANNELS.has(channel) && customerLastReadAt && createdAt) {
    const readMs = Date.parse(customerLastReadAt);
    const sentMs = Date.parse(createdAt);
    if (Number.isFinite(readMs) && Number.isFinite(sentMs) && sentMs <= readMs) {
      return 'read';
    }
  }

  return 'sent';
}
