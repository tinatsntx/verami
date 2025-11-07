import { useCallback, useEffect, useRef, useState } from "react";
import { Audio } from "expo-av";
import { createCallSession, sendCallSignal, endCall, submitCallFeedback, reportCall, type CallSessionResponse } from "../api/voice";

type VoiceStatus = "idle" | "requesting" | "ringing" | "active" | "ended";

export function useVoiceCall(matchId: string) {
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [call, setCall] = useState<CallSessionResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [feedbackSubmitted, setFeedbackSubmitted] = useState(false);
  const [reportMessage, setReportMessage] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const durationTimer = useRef<NodeJS.Timeout | null>(null);

  const reset = useCallback(() => {
    if (durationTimer.current) clearInterval(durationTimer.current);
    wsRef.current?.close();
    wsRef.current = null;
    setDuration(0);
    setFeedbackSubmitted(false);
    setReportMessage(null);
  }, []);

  useEffect(() => {
    return () => {
      reset();
    };
  }, [reset]);

  const connectSignaling = useCallback((url: string, token: string) => {
    const ws = new WebSocket(`${url}?token=${encodeURIComponent(token)}`);
    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === "signal" && data.payload?.type === "answer") {
          setStatus("active");
          if (!durationTimer.current) {
            durationTimer.current = setInterval(() => {
              setDuration((prev) => prev + 1);
            }, 1000);
          }
        }
        if (data.type === "end") {
          setStatus("ended");
          reset();
        }
      } catch (err) {
        console.warn("Unable to parse signaling event", err);
      }
    };
    ws.onerror = (event) => {
      console.warn("Signaling socket error", event);
    };
    wsRef.current = ws;
  }, [reset]);

  const sendSignal = useCallback(
    async (type: string, payload: unknown) => {
      try {
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: "signal", payload: { ...payload, type } }));
        } else if (call) {
          await sendCallSignal(call.callId, type, payload);
        }
      } catch (err) {
        console.warn("Failed to send signal", err);
      }
    },
    [call]
  );

  const startCall = useCallback(async () => {
    try {
      setStatus("requesting");
      setError(null);
      const permission = await Audio.requestPermissionsAsync();
      if (!permission.granted) {
        throw new Error("Microphone permission is required");
      }
      const offer = {
        sdp: "simulated-offer",
        type: "offer",
        candidateType: "host"
      };
      const session = await createCallSession(matchId, offer);
      setCall(session);
      connectSignaling(session.signalingUrl, session.signalingToken);
      await sendSignal("offer", offer);
      setStatus("ringing");
    } catch (err) {
      console.error(err);
      setStatus("idle");
      setError(err instanceof Error ? err.message : "Unable to start call");
    }
  }, [matchId, connectSignaling, sendSignal]);

  const endActiveCall = useCallback(
    async (reason = "completed") => {
      if (!call) return;
      try {
        await endCall(call.callId, reason);
      } catch (err) {
        console.warn("Failed to end call", err);
      } finally {
        setStatus("ended");
        reset();
      }
    },
    [call, reset]
  );

  const submitFeedback = useCallback(
    async (rating: number, notes?: string) => {
      if (!call || feedbackSubmitted) return;
      await submitCallFeedback(call.callId, rating, notes);
      setFeedbackSubmitted(true);
    },
    [call, feedbackSubmitted]
  );

  const report = useCallback(
    async (reason: string, notes?: string) => {
      if (!call) return;
      await reportCall(reason, notes, call.callId, call.peerUserId);
      setReportMessage("Report received — safety team has context.");
    },
    [call]
  );

  return {
    status,
    call,
    error,
    duration,
    feedbackSubmitted,
    reportMessage,
    startCall,
    endCall: endActiveCall,
    submitFeedback,
    report
  };
}
