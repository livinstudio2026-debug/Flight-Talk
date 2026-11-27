'use client';

import { useEffect, useRef, useState } from 'react';
import { MAX_LENGTH } from '@/lib/chat';
import { initials } from '@/lib/format';
import { prepareImage } from '@/lib/imageResize';
import { activeMentionQuery, filterMembers, hasTag } from '@/lib/mentions';
import { useVoiceRecorder } from '@/hooks/useVoiceRecorder';
import VoiceRecorderBar, { MicButton } from './VoiceRecorder';

const ROLE_LABEL = { SUPERVISOR: 'Supervisor', STAFF: 'Staff' };

/**
 * Enter sends, Shift+Enter adds a new line. Disabled (with a note) in archived rooms.
 *  - type "@" to tag a room member (arrow keys + Enter/Tab, or tap a name)
 *  - the picture button picks a photo; it is shrunk, previewed, and sent when you press "Send photo"
 * `members` = the other people in this room (the only ones who can be tagged).
 */
export default function MessageInput({
  disabled,
  members = [],
  replyingTo,
  onCancelReply,
  onSend,
  onSendVoice,
  onSendImage,
}) {
  const [text, setText] = useState('');
  const [tagged, setTagged] = useState([]); // [{ id, name }] picked from the list
  const [picker, setPicker] = useState(null); // { start, query } while "@..." is being typed
  const [pickIndex, setPickIndex] = useState(0);
  const [photo, setPhoto] = useState(null); // { blob, width, height, dataUrl } waiting to be sent
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const box = useRef(null);
  const fileInput = useRef(null);
  const recorder = useVoiceRecorder();
  const voiceActive = recorder.state !== 'idle';

  // Choosing "Reply" puts the cursor straight into the box.
  const replyId = replyingTo?.messageId;
  useEffect(() => {
    if (replyId) box.current?.focus();
  }, [replyId]);

  const suggestions = picker ? filterMembers(members, picker.query) : [];
  const pickerOpen = suggestions.length > 0;

  function grow(el) {
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }

  function refreshPicker(value, caret) {
    const next = activeMentionQuery(value, caret);
    setPicker(next);
    setPickIndex(0);
  }

  function choose(member) {
    if (!picker || !box.current) return;
    const caret = box.current.selectionStart;
    const inserted = `@${member.name} `;
    const next = text.slice(0, picker.start) + inserted + text.slice(caret);
    const position = picker.start + inserted.length;
    setText(next);
    setTagged((cur) => (cur.some((t) => t.id === member.userId) ? cur : [...cur, { id: member.userId, name: member.name }]));
    setPicker(null);
    requestAnimationFrame(() => {
      if (!box.current) return;
      box.current.focus();
      box.current.setSelectionRange(position, position);
      grow(box.current);
    });
  }

  function submit() {
    const body = text.trim();
    if (!body || disabled) return;
    // Only tags that are still in the text (the person may have deleted one after picking it).
    const mentions = tagged.filter((t) => hasTag(body, t.name));
    onSend(body, mentions);
    setText('');
    setTagged([]);
    setPicker(null);
    if (box.current) {
      box.current.style.height = 'auto';
      box.current.focus();
    }
  }

  async function onPickFile(event) {
    const file = event.target.files?.[0];
    event.target.value = ''; // lets the same photo be chosen again later
    if (!file) return;
    setPhotoError('');
    setPhotoBusy(true);
    try {
      setPhoto(await prepareImage(file));
    } catch (error) {
      setPhoto(null);
      setPhotoError(error.message);
    } finally {
      setPhotoBusy(false);
    }
  }

  function sendPhoto() {
    if (!photo) return;
    onSendImage({ blob: photo.blob, width: photo.width, height: photo.height, previewUrl: photo.dataUrl });
    setPhoto(null);
  }

  if (disabled) {
    return (
      <div className="border-t border-slate-200 bg-slate-100 px-4 py-3 text-sm font-medium text-slate-600">
        This room is archived. Messages are read-only.
      </div>
    );
  }

  const nearLimit = text.length > MAX_LENGTH * 0.8;
  const empty = text.trim().length === 0;

  return (
    <div className="relative border-t border-slate-200 bg-white p-3">
      {recorder.error && (
        <p role="alert" data-testid="voice-error" className="mb-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {recorder.error}
        </p>
      )}
      {replyingTo && (
        <div
          data-testid="reply-bar"
          className="mb-2 flex items-center gap-2 rounded-xl border-l-4 border-amber-400 bg-amber-50 px-3 py-1.5 text-xs text-slate-700"
        >
          <div className="min-w-0 flex-1">
            <span className="block truncate font-semibold text-amber-900">Replying to {replyingTo.senderName}</span>
            <span className="block truncate">
              {{ VOICE: '🎤 Voice note', IMAGE: '📷 Photo' }[replyingTo.type] ?? replyingTo.preview}
            </span>
          </div>
          <button
            type="button"
            data-testid="reply-cancel"
            onClick={onCancelReply}
            aria-label="Cancel reply"
            className="rounded px-2 py-1 text-slate-500 hover:bg-white hover:text-slate-800"
          >
            ✕
          </button>
        </div>
      )}
      {photoError && (
        <p role="alert" data-testid="photo-error" className="mb-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {photoError}
        </p>
      )}

      {photoBusy && <p className="mb-2 text-sm text-slate-500">Preparing photo…</p>}
      {photo && (
        <div data-testid="photo-preview" className="mb-2 flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-2">
          {/* eslint-disable-next-line @next/next/no-img-element -- local data URL preview */}
          <img src={photo.dataUrl} alt="Photo to send" className="h-16 w-16 rounded-xl object-cover" />
          <div className="min-w-0 flex-1 text-xs text-slate-600">
            Ready to send ({Math.max(1, Math.round(photo.blob.size / 1024))} KB)
          </div>
          <button
            type="button"
            data-testid="photo-send"
            onClick={sendPhoto}
            className="rounded-xl bg-[#ffb224] px-3 py-1.5 text-sm font-semibold text-[#101a2c] transition hover:bg-[#ffc14d] active:scale-95"
          >
            Send photo
          </button>
          <button
            type="button"
            data-testid="photo-cancel"
            onClick={() => setPhoto(null)}
            className="rounded-xl border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-700 transition hover:bg-white"
          >
            Cancel
          </button>
        </div>
      )}

      {voiceActive ? (
        <VoiceRecorderBar recorder={recorder} onSend={onSendVoice} />
      ) : (
        <>
          {pickerOpen && (
            <ul
              role="listbox"
              aria-label="Tag a person"
              data-testid="mention-list"
              className="absolute inset-x-3 bottom-full z-10 mb-1 max-h-56 overflow-y-auto ft-drop rounded-2xl border border-slate-200 bg-white py-1 shadow-2xl"
            >
              {suggestions.map((member, index) => (
                <li
                  key={member.userId}
                  role="option"
                  aria-selected={index === pickIndex}
                  data-testid="mention-option"
                  onMouseDown={(event) => {
                    event.preventDefault(); // keep the cursor in the text box
                    choose(member);
                  }}
                  onMouseEnter={() => setPickIndex(index)}
                  className={`flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm ${
                    index === pickIndex ? 'bg-amber-50' : ''
                  }`}
                >
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#101a2c] text-xs font-semibold text-amber-300">
                    {initials(member.name)}
                  </span>
                  <span className="font-medium text-slate-900">{member.name}</span>
                  <span className="text-xs text-slate-500">{ROLE_LABEL[member.role] ?? ''}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="flex items-end gap-2">
            <textarea
              ref={box}
              data-testid="chat-input"
              aria-label="Message"
              rows={1}
              maxLength={MAX_LENGTH}
              value={text}
              placeholder={members.length ? 'Type a message… (@ to tag someone)' : 'Type a message…'}
              onChange={(e) => {
                setText(e.target.value);
                grow(e.target);
                if (members.length) refreshPicker(e.target.value, e.target.selectionStart);
              }}
              onKeyUp={(e) => {
                // Caret moved with the arrow keys / Home / End: re-check, but not for keys the list uses.
                if (!members.length || ['ArrowUp', 'ArrowDown', 'Enter', 'Tab', 'Escape'].includes(e.key)) return;
                refreshPicker(e.target.value, e.target.selectionStart);
              }}
              onClick={(e) => members.length && refreshPicker(e.target.value, e.target.selectionStart)}
              onBlur={() => setPicker(null)}
              onKeyDown={(e) => {
                if (pickerOpen) {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setPickIndex((i) => (i + 1) % suggestions.length);
                    return;
                  }
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setPickIndex((i) => (i - 1 + suggestions.length) % suggestions.length);
                    return;
                  }
                  if ((e.key === 'Enter' || e.key === 'Tab') && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    choose(suggestions[pickIndex]);
                    return;
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setPicker(null);
                    return;
                  }
                }
                if (e.key === 'Escape' && replyingTo) {
                  e.preventDefault();
                  onCancelReply?.();
                  return;
                }
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submit();
                }
              }}
              className="max-h-32 min-h-10 flex-1 resize-none rounded-xl border-[1.5px] border-slate-300 px-3.5 py-2 text-sm outline-none transition hover:border-slate-400 focus:border-amber-500 focus:ring-4 focus:ring-amber-200/70"
            />
            {onSendImage && (
              <>
                <input
                  ref={fileInput}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  data-testid="photo-input"
                  className="hidden"
                  onChange={onPickFile}
                />
                <button
                  type="button"
                  data-testid="photo-button"
                  aria-label="Attach a photo"
                  title="Send a photo"
                  disabled={photoBusy}
                  onClick={() => fileInput.current?.click()}
                  className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-300 text-slate-600 transition hover:border-amber-400 hover:bg-amber-50 active:scale-90 disabled:opacity-50"
                >
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                    <rect x="3" y="5" width="18" height="14" rx="2" />
                    <circle cx="9" cy="10.5" r="1.6" />
                    <path d="M4 17l5-5 4 4 3-3 4 4" strokeLinejoin="round" />
                  </svg>
                </button>
              </>
            )}
            {onSendVoice && <MicButton onClick={recorder.start} />}
            <button
              type="button"
              data-testid="chat-send"
              onClick={submit}
              disabled={empty}
              className="h-10 rounded-xl bg-[#ffb224] px-5 text-sm font-semibold text-[#101a2c] shadow-md shadow-amber-500/30 transition hover:bg-[#ffc14d] active:scale-95 disabled:opacity-40 disabled:shadow-none"
            >
              Send
            </button>
          </div>
          <div className="mt-1 flex justify-between text-xs text-slate-500">
            <span>Enter to send · Shift+Enter for a new line</span>
            {nearLimit && (
              <span className={text.length >= MAX_LENGTH ? 'font-medium text-red-600' : 'text-amber-700'}>
                {text.length}/{MAX_LENGTH}
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}
