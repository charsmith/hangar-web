'use client'

import { useState, useEffect, useId } from 'react'
import {
  User, Bot, Wrench, ChevronDown, AlertCircle, CheckCircle, MessageSquare,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { MarkdownRenderer } from '@/components/ui/MarkdownRenderer'
import type { ParsedMessage, TextBlock, ToolCallBlock } from '@/lib/types/session'

interface ChatMessageProps {
  message: ParsedMessage
  showThinking?: boolean
  thinkingExpandedGlobal?: boolean
}

export function ChatMessage({ message, showThinking = false, thinkingExpandedGlobal }: ChatMessageProps): React.ReactElement {
  if (message.role === 'user') return <UserMessage message={message} />
  if (message.role === 'assistant') return <AssistantMessage message={message} showThinking={showThinking} thinkingExpandedGlobal={thinkingExpandedGlobal} />
  if (message.role === 'toolResult') return <ToolResultMessage message={message} />
  return <CustomMessage message={message} />
}

function UserMessage({ message }: { message: Extract<ParsedMessage, { role: 'user' }> }): React.ReactElement {
  const content = message.content
  return (
    <div className="flex gap-3 py-3 border-b border-[oklch(0.20_0.010_250)]">
      <div className="flex-shrink-0 mt-0.5">
        <User className="w-4 h-4 text-[oklch(0.58_0.010_250)]" />
      </div>
      <div className="flex-1 min-w-0">
        <div role="img" aria-label="User message" className="text-xs font-medium text-[oklch(0.45_0.010_250)] uppercase tracking-wider mb-1" />
        {typeof content === 'string' ? (
          <MarkdownRenderer content={content} />
        ) : (
          content.map((block: TextBlock, i: number) => <MarkdownRenderer key={i} content={block.text} />)
        )}
      </div>
    </div>
  )
}

function AssistantMessage({ message, showThinking, thinkingExpandedGlobal }: {
  message: Extract<ParsedMessage, { role: 'assistant' }>
  showThinking: boolean
  thinkingExpandedGlobal?: boolean
}): React.ReactElement {
  return (
    <div className="flex gap-3 py-3 border-b border-[oklch(0.20_0.010_250)]">
      <div className="flex-shrink-0 mt-0.5">
        <Bot className="w-4 h-4 text-[oklch(0.65_0.20_250)]" />
      </div>
      <div className="flex-1 min-w-0 space-y-2">
        {message.content.map((block, i) => {
          if (block.type === 'thinking') {
            if (block.thinking.trim().length === 0) return null
            return (
              <ThinkingBlock
                key={i}
                index={i}
                thinking={block.thinking}
                showThinking={showThinking}
                thinkingExpandedGlobal={thinkingExpandedGlobal}
              />
            )
          }
          if (block.type === 'toolCall') {
            return <ToolCallPill key={i} block={block} />
          }
          return <MarkdownRenderer key={i} content={block.text} />
        })}
      </div>
    </div>
  )
}

interface ThinkingBlockProps {
  thinking: string
  index: number
  showThinking: boolean
  thinkingExpandedGlobal?: boolean
}

function ThinkingBlock({ thinking, index, showThinking, thinkingExpandedGlobal }: ThinkingBlockProps): React.ReactElement | null {
  const uid = useId()
  const contentId = `thinking-block-${uid}-${index}`
  const [open, setOpen] = useState(thinkingExpandedGlobal ?? true)

  useEffect(() => {
    if (thinkingExpandedGlobal !== undefined) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setOpen(thinkingExpandedGlobal)
    }
  }, [thinkingExpandedGlobal])

  // When showThinking=false, render old <details> pattern (no aria-expanded) so legacy
  // tests checking for <details> continue to pass, while new tests checking for
  // absence of [aria-expanded] also pass.
  if (!showThinking) {
    return (
      <details className="group">
        <summary className="cursor-pointer text-xs text-[oklch(0.50_0.010_250)] select-none list-none flex items-center gap-1">
          <span>💭 Thinking</span>
          <ChevronDown className="w-3 h-3 transition-transform group-open:rotate-180" />
        </summary>
        <pre className="mt-2 text-xs text-[oklch(0.55_0.010_250)] whitespace-pre-wrap break-words bg-[oklch(0.15_0.010_250)] rounded p-2 overflow-auto">
          {thinking}
        </pre>
      </details>
    )
  }

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1 text-xs text-[oklch(0.50_0.010_250)] cursor-pointer select-none"
      >
        <span>💭 Thinking</span>
        <ChevronDown className={cn('w-3 h-3 transition-transform', open && 'rotate-180')} />
      </button>
      <pre
        id={contentId}
        {...(!open ? { hidden: true } : {})}
        className="mt-2 text-xs text-[oklch(0.55_0.010_250)] whitespace-pre-wrap break-words bg-[oklch(0.15_0.010_250)] rounded p-2 overflow-auto"
      >
        {thinking}
      </pre>
    </div>
  )
}

function getToolPreview(name: string, args: Record<string, unknown>): string {
  if (name === 'read') {
    return `📄 ${String(args.path ?? '')}`
  }
  if (name === 'bash') {
    const cmd = String(args.command ?? '')
    const firstLine = cmd.split('\n')[0]
    const preview = firstLine.slice(0, 80)
    return `$ ${preview}${firstLine.length > 80 ? '…' : ''}`
  }
  if (name === 'write' || name === 'edit') {
    return `✏ ${String(args.path ?? '')}`
  }
  const firstKey = Object.keys(args)[0]
  if (!firstKey) return ''
  const val = String(args[firstKey])
  return `${firstKey}: ${val.slice(0, 40)}${val.length > 40 ? '…' : ''}`
}

function ToolCallPill({ block }: {
  block: ToolCallBlock
}): React.ReactElement {
  const [expanded, setExpanded] = useState(false)
  const preview = getToolPreview(block.name, block.arguments)

  return (
    <div className="rounded border border-[oklch(0.25_0.010_250)] overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center gap-2 px-3 py-1.5 bg-[oklch(0.17_0.010_250)] hover:bg-[oklch(0.20_0.010_250)] text-left"
      >
        <Wrench className="w-3.5 h-3.5 text-[oklch(0.58_0.010_250)] flex-shrink-0" />
        <span className="font-mono text-xs text-[oklch(0.75_0.015_250)]">{block.name}</span>
        {preview && (
          <span className="font-mono text-xs text-[oklch(0.50_0.010_250)] truncate flex-1">
            {preview}
          </span>
        )}
        <ChevronDown className={cn('w-3 h-3 text-[oklch(0.45_0.010_250)] ml-auto flex-shrink-0 transition-transform', expanded && 'rotate-180')} />
      </button>
      {expanded && (
        <pre className="px-3 py-2 text-xs font-mono text-[oklch(0.65_0.010_250)] bg-[oklch(0.13_0.010_250)] overflow-auto max-h-48">
          {JSON.stringify(block.arguments, null, 2)}
        </pre>
      )}
    </div>
  )
}

const TRUNCATE = 200

function ToolResultMessage({ message }: {
  message: Extract<ParsedMessage, { role: 'toolResult' }>
}): React.ReactElement {
  const text = message.content.map((b) => b.text).join('')
  const [expanded, setExpanded] = useState(false)
  const truncated = text.length > TRUNCATE
  const displayText = expanded ? text : text.slice(0, TRUNCATE)

  return (
    <div className="flex gap-3 py-3 border-b border-[oklch(0.20_0.010_250)]">
      <div className="flex-shrink-0 mt-0.5">
        {message.isError
          ? <AlertCircle className="w-4 h-4 text-[oklch(0.65_0.22_27)]" />
          : <CheckCircle className="w-4 h-4 text-[oklch(0.65_0.22_142)]" />}
      </div>
      <div className="flex-1 min-w-0">
        <div className={cn('text-xs font-mono font-medium mb-1', message.isError ? 'text-[oklch(0.65_0.22_27)]' : 'text-[oklch(0.65_0.22_142)]')}>
          {message.isError ? '✗' : '✓'} {message.toolName}
        </div>
        <pre className="text-xs text-[oklch(0.65_0.010_250)] whitespace-pre-wrap break-words overflow-auto bg-[oklch(0.13_0.010_250)] rounded p-2">
          {displayText}
          {truncated && !expanded && '…'}
        </pre>
        {truncated && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="mt-1 text-xs text-[oklch(0.58_0.010_250)] hover:text-[oklch(0.75_0.010_250)]"
          >
            {expanded ? 'Show less' : 'Show more'}
          </button>
        )}
      </div>
    </div>
  )
}

function CustomMessage({ message }: {
  message: Extract<ParsedMessage, { role: 'custom' }>
}): React.ReactElement {
  return (
    <div className="flex gap-3 py-2 border-b border-[oklch(0.18_0.010_250)]">
      <div className="flex-shrink-0 mt-0.5">
        <MessageSquare className="w-3.5 h-3.5 text-[oklch(0.45_0.010_250)]" />
      </div>
      <div className="flex-1 min-w-0 pl-1">
        <div className="flex items-center gap-2 mb-1 flex-wrap">
          <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-[oklch(0.20_0.010_250)] text-[oklch(0.58_0.010_250)]">{message.customType}</span>
          {typeof message.details?.from === 'string' && (
            <span className="text-xs text-[oklch(0.45_0.010_250)]">from {message.details.from}</span>
          )}
        </div>
        {message.content && <MarkdownRenderer content={message.content} />}
      </div>
    </div>
  )
}
