/**
 * Extension boundary for a future, user-approved device session.
 * v1 uses ordinary QR symbols. It does not instantiate this transport.
 */
export type TransferItem = { kind: 'text'; text: string } | { kind: 'file'; content: Blob; name: string }

export interface PairedTransferSession {
  readonly expiresAt: number
  readonly peerFingerprint: string
  send(item: TransferItem, signal: AbortSignal): Promise<void>
  onReceive(listener: (item: TransferItem) => void): () => void
  close(): void
}
