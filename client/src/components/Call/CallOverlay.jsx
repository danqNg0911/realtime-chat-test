import { useEffect, useRef, useState } from "react";
import { useAppStore } from "../../store";
import { useSocket } from "../../context/SocketContext";
import "./CallOverlay.css";

const CallOverlay = () => {
  const socket = useSocket();
  const {
    callStatus,
    callType,
    callId,
    callPeerId,
    localStream,
    remoteStream,
    setCallStatus,
    setLocalStream,
    resetCall,
  } = useAppStore();

  const localAudioRef = useRef();
  const remoteAudioRef = useRef();
  const localVideoRef = useRef();
  const remoteVideoRef = useRef();
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);

  useEffect(() => {
    if (localAudioRef.current && localStream) {
      localAudioRef.current.srcObject = localStream;
    }
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream]);

  useEffect(() => {
    if (remoteAudioRef.current && remoteStream) {
      remoteAudioRef.current.srcObject = remoteStream;
    }
    if (remoteVideoRef.current && remoteStream) {
      remoteVideoRef.current.srcObject = remoteStream;
    }
  }, [remoteStream]);

  if (callStatus === "idle") return null;

  const endCall = () => {
    if (socket && callPeerId && callId) {
      socket.emit("call:end", { callId, to: callPeerId });
    }
    resetCall();
  };

  const acceptCall = () => {
    if (socket && callPeerId && callId) {
      setCallStatus("connecting");
      socket.emit("call:accept", { callId, to: callPeerId });
    }
  };

  const rejectCall = () => {
    if (socket && callPeerId && callId) {
      socket.emit("call:reject", { callId, to: callPeerId });
    }
    resetCall();
  };

  const toggleMic = () => {
    if (!localStream) return;
    localStream.getAudioTracks().forEach((t) => (t.enabled = !t.enabled));
    setMicOn((v) => !v);
  };

  const toggleCam = () => {
    if (!localStream) return;
    localStream.getVideoTracks().forEach((t) => (t.enabled = !t.enabled));
    setCamOn((v) => !v);
  };

  return (
    <div className="call-overlay">
      <div className="call-card">
        <div className="call-title">
          {callStatus === "incoming" && "Incoming call"}
          {callStatus === "ringing" && "Calling..."}
          {callStatus === "connecting" && "Connecting..."}
          {callStatus === "in-call" && "In call"}
        </div>

        {callType === "video" && (
          <div className="video-stage">
            <video ref={remoteVideoRef} autoPlay playsInline className="remote" />
            <video ref={localVideoRef} autoPlay playsInline muted className="local" />
          </div>
        )}

        {callStatus === "incoming" ? (
          <div className="call-actions">
            <button className="accept" onClick={acceptCall}>Accept</button>
            <button className="reject" onClick={rejectCall}>Reject</button>
          </div>
        ) : (
          <div className="call-actions">
            <button onClick={toggleMic}>{micOn ? "Mute" : "Unmute"}</button>
            {callType === "video" && (
              <button onClick={toggleCam}>{camOn ? "Camera off" : "Camera on"}</button>
            )}
            <button className="end" onClick={endCall}>End</button>
          </div>
        )}

        {callType !== "video" && (
          <>
            <audio ref={localAudioRef} autoPlay muted />
            <audio ref={remoteAudioRef} autoPlay />
          </>
        )}
      </div>
    </div>
  );
};

export default CallOverlay;
