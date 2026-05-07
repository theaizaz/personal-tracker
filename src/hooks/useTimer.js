import { useRef, useCallback, useState } from "react";
import { createSession, endSession, updateSessionDuration } from "./useDb.js";

export function useTimer(dayKey) {
  const intervalRef = useRef(null);
  const sessionIdRef = useRef(null);
  const activeTaskRef = useRef(null);
  const startTimeRef = useRef(null);
  const elapsedBaseRef = useRef(0);
  const runningIdRef = useRef(null);

  const [runningId, _setRunningId] = useState(null);
  const [elapsed, setElapsed] = useState(0);

  function setRunningId(id) {
    runningIdRef.current = id;
    _setRunningId(id);
  }

  function getSecs() {
    if (!startTimeRef.current) return elapsedBaseRef.current;
    return elapsedBaseRef.current + Math.floor((Date.now() - startTimeRef.current) / 1000);
  }

  const stopInterval = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const startTick = useCallback(() => {
    let tick = 0;
    intervalRef.current = setInterval(() => {
      tick++;
      const s = getSecs();
      setElapsed(s);
      if (tick % 10 === 0 && sessionIdRef.current) {
        updateSessionDuration(sessionIdRef.current, s);
      }
    }, 1000);
  }, []);

  const start = useCallback(async (task) => {
    if (runningIdRef.current === task.id) return;

    // Finalize any existing open session
    if (activeTaskRef.current && sessionIdRef.current) {
      stopInterval();
      const secs = getSecs();
      await endSession(sessionIdRef.current, secs);
      sessionIdRef.current = null;
      activeTaskRef.current = null;
      elapsedBaseRef.current = 0;
      startTimeRef.current = null;
    }

    const sessionId = await createSession(task.id, task.goal_id, dayKey);
    sessionIdRef.current = sessionId;
    activeTaskRef.current = task;
    elapsedBaseRef.current = 0;
    startTimeRef.current = Date.now();
    setElapsed(0);
    setRunningId(task.id);
    startTick();
  }, [dayKey, stopInterval, startTick]);

  const pause = useCallback(async () => {
    if (!runningIdRef.current) return;
    stopInterval();
    const secs = getSecs();
    elapsedBaseRef.current = secs;
    startTimeRef.current = null;
    setElapsed(secs);
    if (sessionIdRef.current) await updateSessionDuration(sessionIdRef.current, secs);
    setRunningId(null);
  }, [stopInterval]);

  const resume = useCallback(() => {
    if (!activeTaskRef.current || runningIdRef.current) return;
    startTimeRef.current = Date.now();
    setRunningId(activeTaskRef.current.id);
    startTick();
  }, [startTick]);

  const stop = useCallback(async () => {
    stopInterval();
    const secs = getSecs();
    if (sessionIdRef.current) await endSession(sessionIdRef.current, secs);
    sessionIdRef.current = null;
    activeTaskRef.current = null;
    elapsedBaseRef.current = 0;
    startTimeRef.current = null;
    setRunningId(null);
    setElapsed(0);
  }, [stopInterval]);

  const activeTaskId = activeTaskRef.current?.id ?? null;

  return { start, pause, resume, stop, runningId, elapsed, activeTaskId };
}
