import { fullTimeOf, timeOf } from '@/lib/format';
import { splitByMentions } from '@/lib/mentions';
import ImageBubble from './ImageBubble';
import VoicePlayer from './VoicePlayer';

const ROLE_LABEL = { MANAGER: 'Manager', SUPERVISOR: 'Supervisor' };

const QUOTE_LABEL = { VOICE: '🎤 Voice note', IMAGE: '📷 Photo' };

/** The quoted message shown above a reply. Click jumps to the original when it is on screen. */
function ReplyQuote({ reply, own, onJump }) {
  const text = QUOTE_LABEL[reply.type] ?? (reply.preview || 'Message');
  const tone = own
    ? 'border-amber-500 bg-amber-50 text-slate-900'
    : 'border-slate-400 bg-white text-slate-800';
  const className = `mb-1 block max-w-[85%] truncate rounded-lg border-l-4 px-2 py-1 text-left text-xs ${tone}`;
  const content = (
    <>
      <span className="block truncate font-semibold">{reply.senderName}</span>
      <span className="block truncate">{text}</span>
    </>
  );
  return onJump ? (
    <button type="button" data-testid="reply-quote" onClick={() => onJump(reply.messageId)} className={className}>
      {content}
    </button>
  ) : (
    <div data-testid="reply-quote" className={className}>
      {content}
    </div>
  );
}

/** Message text with @tags highlighted. Still plain text (React escapes it). */
function MessageText({ body, mentions, meId, own }) {
  return splitByMentions(body, mentions).map((part, index) => {
    if (!part.mention) return part.text;
    const me = part.mention.id === meId;
    const tone = me
      ? 'rounded bg-amber-200 px-0.5 font-semibold text-amber-900'
      : own
        ? 'font-semibold text-amber-300 underline'
        : 'font-semibold text-sky-700';
    return (
      <span key={index} data-testid={me ? 'mention-me' : 'mention'} className={tone}>
        {part.text}
      </span>
    );
  });
}

/**
 * One message: sender name above, text, time below. Own messages sit on the right.
 * Text is rendered as plain text (React escapes it); line breaks are kept.
 */
export default function MessageBubble({ message, own, meId, onRetry, onDiscard, onReply, onJumpTo }) {
  const failed = message.status === 'failed';
  const queued = message.status === 'queued';
  const sending = message.status === 'sending' || queued;
  const mentionsMe = Boolean(meId) && !own && (message.mentions ?? []).some((m) => m.id === meId);

  return (
    <div
      id={message.id ? `msg-${message.id}` : undefined}
      data-testid={`message-${message.id ?? message.clientId}`}
      className={`ft-msg flex flex-col ${own ? 'items-end' : 'items-start'}`}
    >
      <div className="mb-0.5 max-w-[85%] truncate px-1 text-xs font-medium text-slate-600">
        {message.sender.name}
        {own && <span className="font-normal text-slate-400"> (you)</span>}
        {ROLE_LABEL[message.sender.role] && (
          <span className="ml-1 font-normal text-slate-400">
            · {ROLE_LABEL[message.sender.role]}
          </span>
        )}
      </div>
      {message.replyTo && <ReplyQuote reply={message.replyTo} own={own} onJump={onJumpTo} />}
      {message.type === 'IMAGE' ? (
        <ImageBubble message={message} sending={sending} failed={failed} />
      ) : message.type === 'VOICE' ? (
        <div className={`${sending ? 'opacity-60' : ''} ${failed ? 'rounded-2xl ring-2 ring-red-400' : ''}`}>
          <VoicePlayer message={message} own={own} />
        </div>
      ) : (
        <div
          className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm ${
            own
              ? 'rounded-br-md bg-[#101a2c] text-white shadow-md shadow-slate-900/20'
              : 'rounded-bl-md border border-slate-200 bg-white text-slate-900 shadow-sm'
          } ${sending ? 'opacity-60' : ''} ${failed ? 'ring-2 ring-red-400' : mentionsMe ? 'ring-2 ring-amber-400' : ''}`}
        >
          <MessageText body={message.body} mentions={message.mentions} meId={meId} own={own} />
        </div>
      )}
      <div className="mt-0.5 px-1 text-xs text-slate-500">
        {failed ? (
          <span role="alert" className="text-red-600">
            Not sent{message.error ? `: ${message.error}` : ''} ·{' '}
            <button
              type="button"
              onClick={() => onRetry(message)}
              className="font-medium underline"
            >
              Retry
            </button>{' '}
            ·{' '}
            <button type="button" onClick={() => onDiscard(message)} className="underline">
              Discard
            </button>
          </span>
        ) : queued ? (
          <span role="status" data-testid="queued-label" className="font-medium text-amber-700">
            Offline – will send when you have signal ·{' '}
            <button type="button" onClick={() => onRetry(message)} className="underline">
              Send now
            </button>{' '}
            ·{' '}
            <button type="button" onClick={() => onDiscard(message)} className="underline">
              Discard
            </button>
          </span>
        ) : sending ? (
          'Sending…'
        ) : (
          <>
            <time dateTime={message.createdAt} title={fullTimeOf(message.createdAt)}>
              {timeOf(message.createdAt)}
            </time>
            {onReply && message.id && (
              <>
                {' · '}
                <button
                  type="button"
                  data-testid="reply-button"
                  onClick={() => onReply(message)}
                  className="font-semibold text-amber-700 hover:underline"
                >
                  Reply
                </button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
