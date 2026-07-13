'use client'

import { useState, useMemo } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { format } from 'date-fns'
import { X, ChevronLeft, ChevronRight, ArrowDown } from 'lucide-react'
import { MarkdownRenderer } from '@/components/ui/MarkdownRenderer'
import type { ComsEvent } from '@/lib/types/run'
import type { TaskSubtask } from '@/lib/types/task'

export interface MessageModalProps {
  /** Currently selected event; null = dialog closed */
  event: ComsEvent | null
  /** Navigable events list for prev/next (send, reply, broadcast) */
  events: ComsEvent[]
  /** Subtask list for aside lookup by msg_id */
  tasks?: TaskSubtask[]
  onClose: () => void
  /** Called when "Jump to reply ↓" is clicked; receives the reply's msg_id */
  onJumpToReply: (msgId: string) => void
}

const NAV_EVENTS = new Set(['send', 'reply', 'broadcast'])

export function MessageModal({
  event,
  events,
  tasks,
  onClose,
  onJumpToReply,
}: MessageModalProps) {
  const navEvents = useMemo(() => events.filter((e) => NAV_EVENTS.has(e.event)), [events])
  const [current, setCurrent] = useState<ComsEvent | null>(event)
  const [prevEvent, setPrevEvent] = useState(event)

  // Derived-state pattern (React docs: "Storing information from previous renders"):
  // reset internal navigation when the parent-controlled event prop changes.
  if (prevEvent !== event) {
    setPrevEvent(event)
    setCurrent(event)
  }

  const activeEvent = current ?? event
  if (!activeEvent) return null

  const idx = navEvents.findIndex((e) =>
    activeEvent.msg_id
      ? e.msg_id === activeEvent.msg_id && e.event === activeEvent.event
      : e.ts === activeEvent.ts
  )

  const matchingReply =
    activeEvent.event === 'send' && activeEvent.msg_id
      ? (navEvents.find(
          (e) => e.event === 'reply' && e.msg_id === activeEvent.msg_id
        ) ?? null)
      : null

  const subtask =
    tasks?.find((s) => s.msg_id && s.msg_id === activeEvent.msg_id) ?? null

  const content = activeEvent.body ?? activeEvent.preview ?? ''

  return (
    <Dialog.Root open={!!activeEvent} onOpenChange={(open) => { if (!open) onClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/50 z-40" />
        <Dialog.Content
          className="fixed top-1/2 left-1/2 z-50 -translate-x-1/2 -translate-y-1/2 w-full max-w-2xl max-h-[80vh] overflow-y-auto bg-[oklch(0.15_0.015_250)] border border-[oklch(0.25_0.010_250)] rounded-[var(--radius-lg)] p-5 shadow-xl"
          aria-describedby="modal-preview-desc"
        >
          {/* Accessible title (visually hidden) */}
          <Dialog.Title className="sr-only">
            {`Message: ${activeEvent.from}${activeEvent.to ? ` → ${activeEvent.to}` : ''}`}
          </Dialog.Title>
          <Dialog.Description id="modal-preview-desc" className="sr-only">
            Coms event detail
          </Dialog.Description>

          {/* Header */}
          <div className="flex items-start justify-between mb-4">
            <div>
              <div className="font-mono text-sm text-[oklch(0.80_0.15_250)]">
                {`${activeEvent.from}${activeEvent.to ? ` → ${activeEvent.to}` : ''}`}
              </div>
              <div className="flex gap-3 mt-1 text-xs text-[oklch(0.45_0.010_250)]">
                <span>{format(new Date(activeEvent.ts), 'PPp')}</span>
                {activeEvent.msg_id && (
                  <span className="font-mono">{activeEvent.msg_id.slice(-8)}</span>
                )}
              </div>
            </div>
            <Dialog.Close asChild>
              <button
                aria-label="Close"
                className="text-[oklch(0.45_0.010_250)] hover:text-[oklch(0.95_0.005_250)] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </Dialog.Close>
          </div>

          {/* Body */}
          {content && (
            <div className="rounded-[var(--radius-md)] bg-[oklch(0.12_0.015_250)] p-4 mb-4">
              <MarkdownRenderer content={content} />
            </div>
          )}

          {/* Subtask aside */}
          {subtask && (
            <aside className="mb-4 p-3 rounded-[var(--radius-md)] border border-[oklch(0.25_0.010_250)] text-xs">
              <div className="font-medium text-[oklch(0.80_0.010_250)] mb-1">Subtask</div>
              <div className="text-[oklch(0.58_0.010_250)]">
                Step: <span className="font-mono">{subtask.step}</span>
              </div>
              <div className="text-[oklch(0.58_0.010_250)]">
                Assignee: <span className="font-mono">{subtask.assignee}</span>
              </div>
              {subtask.started_at && subtask.completed_at && (
                <div className="text-[oklch(0.58_0.010_250)]">
                  Duration:{' '}
                  {(
                    (Date.parse(subtask.completed_at) - Date.parse(subtask.started_at)) /
                    1000
                  ).toFixed(1)}
                  s
                </div>
              )}
            </aside>
          )}

          {/* Footer: jump + prev/next nav */}
          <div className="flex items-center justify-between">
            <div>
              {matchingReply?.msg_id && (
                <button
                  onClick={() => {
                    onJumpToReply(matchingReply.msg_id!)
                  }}
                  className="flex items-center gap-1 text-sm text-[oklch(0.65_0.20_250)] hover:underline"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                  Jump to reply
                </button>
              )}
            </div>
            <div className="flex gap-1">
              <button
                aria-label="Previous message"
                disabled={idx <= 0}
                onClick={() => {
                  if (idx > 0) setCurrent(navEvents[idx - 1])
                }}
                className="p-1.5 rounded disabled:opacity-30 hover:text-white transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                aria-label="Next message"
                disabled={idx >= navEvents.length - 1}
                onClick={() => {
                  if (idx < navEvents.length - 1) setCurrent(navEvents[idx + 1])
                }}
                className="p-1.5 rounded disabled:opacity-30 hover:text-white transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
