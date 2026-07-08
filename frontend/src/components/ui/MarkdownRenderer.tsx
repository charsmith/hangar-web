'use client'

import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeSanitize from 'rehype-sanitize'
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter'
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism'
import { cn } from '@/lib/utils'

interface MarkdownRendererProps {
  content: string
  className?: string
}

export function MarkdownRenderer({ content, className }: MarkdownRendererProps) {
  return (
    <div
      className={cn(
        'prose prose-invert max-w-none',
        'prose-headings:text-[oklch(0.95_0.005_250)] prose-headings:font-semibold',
        'prose-p:text-[oklch(0.85_0.005_250)] prose-p:leading-relaxed',
        'prose-a:text-[oklch(0.65_0.20_250)] prose-a:no-underline hover:prose-a:underline',
        'prose-code:text-[oklch(0.80_0.10_250)] prose-code:bg-[oklch(0.18_0.010_250)] prose-code:px-1 prose-code:py-0.5 prose-code:rounded prose-code:text-sm',
        'prose-pre:bg-transparent prose-pre:p-0',
        'prose-blockquote:border-l-[oklch(0.65_0.20_250)] prose-blockquote:text-[oklch(0.58_0.010_250)]',
        'prose-strong:text-[oklch(0.95_0.005_250)]',
        'prose-hr:border-[oklch(0.25_0.010_250)]',
        'prose-table:text-sm',
        'prose-th:text-[oklch(0.95_0.005_250)] prose-th:bg-[oklch(0.18_0.010_250)]',
        'prose-td:border-[oklch(0.25_0.010_250)]',
        className
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize]}
        components={{
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          code({ className: cls, children, ...props }: any) {
            const match = /language-(\w+)/.exec(cls ?? '')
            const isBlock = match != null
            if (!isBlock) {
              return (
                <code className={cls} {...props}>
                  {children}
                </code>
              )
            }
            return (
              <SyntaxHighlighter
                style={oneDark}
                language={match[1]}
                PreTag="div"
                customStyle={{
                  margin: 0,
                  borderRadius: 'var(--radius-md)',
                  fontSize: '0.875rem',
                }}
              >
                {String(children).replace(/\n$/, '')}
              </SyntaxHighlighter>
            )
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
}
