import { createContext, useContext, useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { useAppStore } from "../store";
import { HOST } from "../utils/constants";
import { getIceServers } from "../lib/webrtc";

const SocketContext = createContext(null);

export const useSocket = () => {
  return useContext(SocketContext);
};

export const SocketProvider = ({ children }) => {
  const socket = useRef();
  const [socketValue, setSocketValue] = useState();
  const { userInfo } = useAppStore();

  useEffect(() => {
    if (userInfo) {
      socket.current = io(HOST, {
        withCredentials: true,
        query: { userId: userInfo.id },
      });
      socket.current.on("connect", () => {
        console.log("Connected to socket server");
        setSocketValue(socket.current);
      });

      // --- Call helpers (1-1 audio/video) + Group ---
      const ensureLocalStream = async () => {
        const { localStream, setLocalStream, callType } = useAppStore.getState();
        if (localStream) {
          // If current stream lacks video but call is video, try to add video track
          if (callType === "video" && localStream.getVideoTracks().length === 0) {
            try {
              const cam = await navigator.mediaDevices.getUserMedia({ video: true });
              cam.getVideoTracks().forEach((t) => localStream.addTrack(t));
            } catch (e) {
              console.warn("Failed to attach camera to existing stream", e);
            }
          }
          return localStream;
        }
        const constraints =
          callType === "video"
            ? { audio: true, video: true }
            : { audio: true };
        try {
          const stream = await navigator.mediaDevices.getUserMedia(constraints);
          setLocalStream(stream);
          return stream;
        } catch (err) {
          console.error("getUserMedia failed", err);
          // Fallback: try audio-only
          try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            setLocalStream(stream);
            return stream;
          } catch (err2) {
            console.error("getUserMedia audio-only failed", err2);
            throw err2;
          }
        }
      };

      const ensurePeerConnection = async (peerUserId, callId) => {
        const {
          peerConnection,
          setPeerConnection,
          setRemoteStream,
          setCallStatus,
        } = useAppStore.getState();
        if (peerConnection) return peerConnection;
        const pc = new RTCPeerConnection({ iceServers: getIceServers() });
        try {
          pc.addTransceiver("audio", { direction: "sendrecv" });
          pc.addTransceiver("video", { direction: "sendrecv" });
        } catch (_) {}
        pc.onicecandidate = (e) => {
          if (e.candidate) {
            socket.current.emit("webrtc:ice", {
              callId,
              to: peerUserId,
              candidate: e.candidate,
            });
          }
        };
        pc.ontrack = (e) => {
          setRemoteStream(e.streams[0]);
          setCallStatus("in-call");
        };
        pc.onconnectionstatechange = () => {
          console.log("[pc] state", pc.connectionState);
        };
        setPeerConnection(pc);
        return pc;
      };

      const addLocalTracksIfNeeded = async (pc) => {
        const { localStream } = useAppStore.getState();
        if (!localStream) return;
        const kindsPresent = new Set(
          pc
            .getSenders()
            .filter((s) => s.track)
            .map((s) => s.track.kind)
        );
        // Add audio track if missing
        if (!kindsPresent.has("audio")) {
          localStream
            .getAudioTracks()
            .forEach((t) => pc.addTrack(t, localStream));
        }
        // Add video track if we have one and it's not yet added
        const hasLocalVideo = localStream.getVideoTracks().length > 0;
        if (hasLocalVideo && !kindsPresent.has("video")) {
          localStream
            .getVideoTracks()
            .forEach((t) => pc.addTrack(t, localStream));
        }
      };

      // Group: get or create per-peer RTCPeerConnection
      const getOrCreateGroupPC = async (peerId, groupId) => {
        const { groupPeers, setGroupPeer } = useAppStore.getState();
        let pc = groupPeers?.[peerId]?.pc;
        if (pc) return pc;
        pc = new RTCPeerConnection({ iceServers: getIceServers() });
        pc.onicecandidate = (e) => {
          if (e.candidate) {
            socket.current.emit("group:webrtc:ice", {
              groupId,
              to: peerId,
              candidate: e.candidate,
            });
          }
        };
        pc.ontrack = (e) => {
          useAppStore.getState().setGroupPeer(peerId, { stream: e.streams[0] });
          useAppStore.getState().setGroupCallStatus("in-call");
        };
        // Prepare to send/recv both kinds
        try {
          pc.addTransceiver("audio", { direction: "sendrecv" });
          pc.addTransceiver("video", { direction: "sendrecv" });
        } catch (_) {}
        setGroupPeer(peerId, { pc });
        return pc;
      };

      const handleReceiveMessage = (message) => {
        const {
          selectedChatData,
          selectedChatType,
          addMessage,
          addContactsInDMContacts,
        } = useAppStore.getState();

        if (
          selectedChatType !== undefined &&
          (selectedChatData._id === message.sender._id ||
            selectedChatData._id === message.recipient._id)
        ) {
          console.log("message rcvd", message);
          addMessage(message);
        }
        addContactsInDMContacts(message);
      };

      const handleReceiveGroupMessage = (message) => {
        const {
          selectedChatData,
          selectedChatType,
          addMessage,
          sortGroupList,
        } = useAppStore.getState();
        if (
          selectedChatType !== undefined &&
          selectedChatData._id === message.groupId
        ) {
          addMessage(message);
        }
        sortGroupList(message.group);
      };
      const handleReceiveGroupCreation = (group) => {
        const { addGroup } = useAppStore.getState();
        addGroup(group);
      };

      const handleReceiveFriendRequest = (friendRequest) => {
        const { friendRequests, setFriendRequests, setFriendRequestsCount } =
          useAppStore.getState();

        const formattedFriendRequest = {
          email: friendRequest.email,
          firstName: friendRequest.firstName,
          lastName: friendRequest.lastName,
          image: friendRequest.image,
        };

        // Check if the friend request already exists
        const requestExists = friendRequests.some(
          (req) => req.email === formattedFriendRequest.email
        );

        // Only add the formatted friend request if it doesn't already exist
        if (!requestExists) {
          setFriendRequestsCount(friendRequests.length + 1);
          setFriendRequests([formattedFriendRequest, ...friendRequests]);
        } else {
          console.log("Friend request already exists.");
        }
      };

      socket.current.on("receiveMessage", handleReceiveMessage);
      socket.current.on("receiveGroupCreation", handleReceiveGroupCreation);
      socket.current.on("receiveGroupMessage", handleReceiveGroupMessage);
      socket.current.on("receiveFriendRequest", handleReceiveFriendRequest);

      // --- Signaling events ---
      socket.current.on("call:incoming", (data) => {
        console.log("[signal] incoming call", data);
        const { setCallId, setCallPeerId, setCallType, setCallStatus } =
          useAppStore.getState();
        setCallId(data.callId);
        setCallPeerId(data.from);
        setCallType(data.type || "audio");
        setCallStatus("incoming");
      });

      socket.current.on("call:accept", async (data) => {
        console.log("[signal] call accepted", data);
        // We are the caller; create offer
        const {
          callPeerId,
          callId,
          setCallStatus,
          peerConnection,
        } = useAppStore.getState();
        const peerId = data.from || callPeerId;
        const id = data.callId || callId;
        setCallStatus("connecting");
        const pc = await ensurePeerConnection(peerId, id);
        await ensureLocalStream();
        await addLocalTracksIfNeeded(pc);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        console.log("[signal] sending offer", { to: peerId, callId: id });
        socket.current.emit("webrtc:offer", { callId: id, to: peerId, sdp: offer });
      });

      socket.current.on("call:reject", () => {
        console.log("[signal] call rejected");
        const { resetCall } = useAppStore.getState();
        resetCall();
      });

      socket.current.on("call:end", () => {
        console.log("[signal] call ended by peer");
        const { resetCall } = useAppStore.getState();
        resetCall();
      });

      socket.current.on("webrtc:offer", async (data) => {
        console.log("[signal] received offer", data);
        // We are the callee after accepting
        const { setCallStatus, setCallId, setCallPeerId } =
          useAppStore.getState();
        setCallId(data.callId);
        setCallPeerId(data.from);
        const pc = await ensurePeerConnection(data.from, data.callId);
        await ensureLocalStream();
        await addLocalTracksIfNeeded(pc);
        await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        console.log("[signal] sending answer", { to: data.from, callId: data.callId });
        socket.current.emit("webrtc:answer", {
          callId: data.callId,
          to: data.from,
          sdp: answer,
        });
        setCallStatus("connecting");
      });

      socket.current.on("webrtc:answer", async (data) => {
        console.log("[signal] received answer", data);
        const { peerConnection } = useAppStore.getState();
        if (peerConnection) {
          await peerConnection.setRemoteDescription(
            new RTCSessionDescription(data.sdp)
          );
        }
      });

      socket.current.on("webrtc:ice", async (data) => {
        // Some browsers send end-of-candidates with null; we ignore here
        // Add non-null candidates
        if (data?.candidate) {
          console.log("[signal] received ice", data.candidate?.type || "candidate");
        }
        const { peerConnection } = useAppStore.getState();
        if (peerConnection && data.candidate) {
          try {
            await peerConnection.addIceCandidate(new RTCIceCandidate(data.candidate));
          } catch (err) {
            console.error("Error adding ICE candidate", err);
          }
        }
      });

      // --- Group call signaling ---
      socket.current.on("group:call:incoming", (data) => {
        const {
          setGroupCallStatus,
          setGroupCallId,
          selectedChatType,
          selectedChatData,
          setCallType,
        } = useAppStore.getState();
        if (
          selectedChatType === "group" && selectedChatData?._id === data.groupId
        ) {
          setGroupCallId(data.groupId);
          setCallType(data.type || "audio");
          setGroupCallStatus("incoming");
        }
      });

      socket.current.on("group:call:peers", async (data) => {
        const { groupCallId, callType, setGroupCallStatus } = useAppStore.getState();
        setGroupCallStatus("connecting");
        await ensureLocalStream();
        const peers = data.peers || [];
        for (const pid of peers) {
          if (pid === userInfo.id) continue;
          const pc = await getOrCreateGroupPC(pid, groupCallId);
          await addLocalTracksIfNeeded(pc);
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          socket.current.emit("group:webrtc:offer", {
            groupId: groupCallId,
            to: pid,
            sdp: offer,
          });
        }
      });

      socket.current.on("group:call:new-peer", async (data) => {
        // A new peer joined after us; we should initiate offer to them
        const { groupCallId } = useAppStore.getState();
        await ensureLocalStream();
        const pc = await getOrCreateGroupPC(data.userId, groupCallId);
        await addLocalTracksIfNeeded(pc);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.current.emit("group:webrtc:offer", {
          groupId: groupCallId,
          to: data.userId,
          sdp: offer,
        });
      });

      socket.current.on("group:webrtc:offer", async (data) => {
        const pc = await getOrCreateGroupPC(data.from, data.groupId);
        await ensureLocalStream();
        await addLocalTracksIfNeeded(pc);
        await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.current.emit("group:webrtc:answer", {
          groupId: data.groupId,
          to: data.from,
          sdp: answer,
        });
      });

      socket.current.on("group:webrtc:answer", async (data) => {
        const { groupPeers } = useAppStore.getState();
        const pc = groupPeers?.[data.from]?.pc;
        if (pc) await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
      });

      socket.current.on("group:webrtc:ice", async (data) => {
        const { groupPeers } = useAppStore.getState();
        const pc = groupPeers?.[data.from]?.pc;
        if (pc && data.candidate) {
          try { await pc.addIceCandidate(new RTCIceCandidate(data.candidate)); } catch (e) {}
        }
      });

      socket.current.on("group:call:left", (data) => {
        useAppStore.getState().removeGroupPeer(data.userId);
      });

      socket.current.on("group:call:ended", () => {
        useAppStore.getState().resetGroupCall();
      });

      return () => {
        try { socket.current.disconnect(); } catch (_) {}
        setSocketValue(undefined);
      };
    }
  }, [userInfo]);

  return (
    <SocketContext.Provider value={socketValue}>{children}</SocketContext.Provider>
  );
};
