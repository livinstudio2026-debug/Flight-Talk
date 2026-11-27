'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export const MAX_VOICE_SECONDS = 60;

const CANDIDATE_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/ogg',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
];

const pickMimeType = () => {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return '';
  return CANDIDATE_TYPES.find((type) => MediaRecorder.isTypeSupported(type)) ?? '';
};

function describeError(error) {
  switch (error?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Microphone access was blocked. Allow the microphone for this site in your browser settings, then try again.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No microphone was found on this device.';
    case 'NotReadableError':
      return 'The microphone is being used by another app.';
    default:
      return 'Could not start recording on this device.';
  }
}

export function useVoiceRecorder() {
  const [state, setState] = useState('idle');
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState('');
  const [recording, setRecording] = useState(null);

  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const startedAtRef = useRef(0);
  const discardRef = useRef(false);
  const urlRef = useRef(null);

  const stopTimer = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
  };

  const releaseStream = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  };

  const revokeUrl = () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
  };

  const reset = useCallback(() => {
    stopTimer();
    revokeUrl();
    setRecording(null);
    setElapsed(0);
    setError('');
    setState('idle');
  }, []);

  const finish = useCallback(() => {
    stopTimer();
    releaseStream();
    recorderRef.current = null;
    if (discardRef.current) {
      chunksRef.current = [];
      reset();
      return;
    }
    const mimeType = chunksRef.current[0]?.type || pickMimeType() || 'audio/webm';
    const blob = new Blob(chunksRef.current, { type: mimeType });
    chunksRef.current = [];
    const duration = Math.min((performance.now() - startedAtRef.current) / 1000, MAX_VOICE_SECONDS);
    if (blob.size === 0 || duration < 0.5) {
      setError('That recording was too short. Hold on a little longer and try again.');
      setState('idle');
      return;
    }
    revokeUrl();
    urlRef.current = URL.createObjectURL(blob);
    setRecording({ blob, url: urlRef.current, duration, mimeType });
    setElapsed(Math.round(duration));
    setState('preview');
  }, [reset]);

  const stop = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      discardRef.current = false;
      recorder.stop();
    }
  }, []);

  const cancel = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      discardRef.current = true;
      recorder.stop();
    } else {
      reset();
    }
  }, [reset]);

  const start = useCallback(async () => {
    if (state === 'recording' || state === 'requesting') return;
    reset();
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Voice recording is not supported here. Use https (or localhost) and a current browser.');
      return;
    }
    setState('requesting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = pickMimeType();
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: 32000,
      });
      chunksRef.current = [];
      discardRef.current = false;
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        discardRef.current = true;
        setError('Recording failed. Please try again.');
        if (recorder.state !== 'inactive') recorder.stop();
        else finish();
      };
      recorder.onstop = finish;
      recorderRef.current = recorder;
      recorder.start(250);
      startedAtRef.current = performance.now();
      setElapsed(0);
      setState('recording');
      timerRef.current = setInterval(() => {
        const seconds = (performance.now() - startedAtRef.current) / 1000;
        setElapsed(Math.floor(seconds));
        if (seconds >= MAX_VOICE_SECONDS) stop();
      }, 200);
    } catch (err) {
      releaseStream();
      setError(describeError(err));
      setState('idle');
    }
  }, [state, reset, finish, stop]);

  useEffect(
    () => () => {
      stopTimer();
      discardRef.current = true;
      const recorder = recorderRef.current;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.onerror = null;
        if (recorder.state !== 'inactive') recorder.stop();
      }
      releaseStream();
      revokeUrl();
    },
    [],
  );

  return { state, elapsed, error, recording, start, stop, cancel, reset };
}
