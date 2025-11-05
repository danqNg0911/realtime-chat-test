import { Server as SocketIOServer } from "socket.io";
import Message from "./models/MessageModel.js";
import Group from "./models/GroupModel.js";

const setupSocket = (server) => {
  console.log("Socket.io server started");

  const io = new SocketIOServer(server, {
    cors: {
      origin: [process.env.ORIGIN],
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
      credentials: true,
    },
  });

  const userSocketMap = new Map();
  const groupCallMembers = new Map(); // groupId -> Set(userId)

  const disconnect = (socket) => {
    console.log(`Client disconnected: ${socket.id}`);
    let disconnectedUserId = null;
    for (const [userId, socketId] of userSocketMap.entries()) {
      if (socketId === socket.id) {
        userSocketMap.delete(userId);
        disconnectedUserId = userId;
        break;
      }
    }
    if (disconnectedUserId) {
      // Remove from any ongoing group calls and notify peers
      for (const [groupId, members] of groupCallMembers.entries()) {
        if (members.has(disconnectedUserId)) {
          members.delete(disconnectedUserId);
          for (const peerId of members) {
            const peerSock = userSocketMap.get(peerId);
            if (peerSock) io.to(peerSock).emit("group:call:left", { userId: disconnectedUserId });
          }
        }
      }
    }
  };

  const sendMessage = async (message) => {
    console.log(userSocketMap);

    const senderSocketId = userSocketMap.get(message.sender);
    const recipientSocketId = userSocketMap.get(message.recipient);
    // const recipientSocketId = message.recipient;

    console.log(
      `Sending message to ${recipientSocketId} from ${senderSocketId}`
    );

    // console.log("recipient: ", message.recipient);
    // console.log("recipientId: ", recipientSocketId);

    const createdMessage = await Message.create(message);

    const messageData = await Message.findById(createdMessage._id)
      .populate("sender", "id email firstName lastName image color")
      .populate("recipient", "id email firstName lastName image color");

    if (recipientSocketId) {
      io.to(recipientSocketId).emit("receiveMessage", messageData);
    }
    if (senderSocketId) {
      io.to(senderSocketId).emit("receiveMessage", messageData);
    }
  };

  const sendFriendRequest = async (friendRequest) => {
    // console.log(friendRequest);
    const recipientSocketId = userSocketMap.get(friendRequest.target._id);
    const senderSocketId = userSocketMap.get(friendRequest.friendRequest.id);

    console.log(
      `Sending friend request to ${recipientSocketId} from ${senderSocketId}`
    );
    if (recipientSocketId) {
      io.to(recipientSocketId).emit(
        "receiveFriendRequest",
        friendRequest.friendRequest
      );
    }
  };

  const sendGroupMessage = async (message) => {
    // console.log("inside send group message");
    const { groupId, sender, content, messageType, fileUrl } = message;
    // console.log("msg content: " + content);
    const createdMessage = await Message.create({
      sender,
      recipient: null,
      content,
      messageType,
      timestamp: new Date(),
      fileUrl,
    });
    const messageData = await Message.findById(createdMessage._id)
      .populate("sender", "id email firstName lastName image color")
      .exec();
    // console.log("messageData: " + messageData);
    // Select only the fields you want to store in the lastMessage
    const lastMessageData = {
      content: messageData.content,
      messageType: messageData.messageType,
      timestamp: messageData.timestamp,
      fileUrl: messageData.fileUrl,
    };
    // Update the group with the new message and store only selected fields in lastMessage
    await Group.findByIdAndUpdate(groupId, {
      $push: { messages: createdMessage._id }, // Push the message ID to the messages array
      $set: { lastMessage: lastMessageData }, // Store only selected fields in lastMessage
    });
    const group = await Group.findById(groupId).populate("members");
    const finalData = { ...messageData._doc, groupId: group._id, group: group };
    // console.log("finalData: " + finalData);
    if (group && group.members) {
      group.members.forEach((member) => {
        // console.log("member: " + member);
        const memberSocketId = userSocketMap.get(member._id.toString());
        if (memberSocketId) {
          io.to(memberSocketId).emit("receiveGroupMessage", finalData);
        }
      });
    }
  };
  const createGroup = async (group) => {
    console.log(group);
    if (group && group.members) {
      group.members.forEach((member) => {
        const memberSocketId = userSocketMap.get(member);
        if (memberSocketId) {
          io.to(memberSocketId).emit("receiveGroupCreation", group);
        }
      });
    }
  };

  io.on("connection", (socket) => {
    console.log(`Socket ${socket.id} connected.`);
    const userId = socket.handshake.query.userId;

    if (userId) {
      userSocketMap.set(userId, socket.id);
      console.log(`User connected: ${userId} with socket id: ${socket.id}`);
    } else {
      console.log("User ID not provided during connection.");
    }

    socket.on("sendMessage", sendMessage);
    socket.on("sendFriendRequest", sendFriendRequest);
    socket.on("sendGroupMessage", sendGroupMessage);
    socket.on("createGroup", createGroup);

    // --- Call signaling (1-1) ---
    socket.on("call:invite", (data) => {
      const { to, from, callId, type } = data;
      const recipientSocketId = userSocketMap.get(to);
      if (recipientSocketId) {
        io.to(recipientSocketId).emit("call:incoming", { callId, from, type });
      }
    });

    socket.on("call:accept", (data) => {
      const { to, callId } = data;
      const recipientSocketId = userSocketMap.get(to);
      if (recipientSocketId) {
        io.to(recipientSocketId).emit("call:accept", { callId, from: socket.handshake.query.userId });
      }
    });

    socket.on("call:reject", (data) => {
      const { to, callId } = data;
      const recipientSocketId = userSocketMap.get(to);
      if (recipientSocketId) {
        io.to(recipientSocketId).emit("call:reject", { callId });
      }
    });

    socket.on("call:end", async (data) => {
      const { to, callId } = data;
      const from = socket.handshake.query.userId;
      const recipientSocketId = userSocketMap.get(to);
      if (recipientSocketId) {
        io.to(recipientSocketId).emit("call:end", { callId });
      }
      // Create a text message to log call end in DM
      try {
        await sendMessage({
          sender: from,
          recipient: to,
          content: "📞 Cuộc gọi thoại đã kết thúc",
          messageType: "text",
          fileUrl: undefined,
        });
      } catch (err) {
        console.error("Failed to create call end message", err);
      }
    });

    socket.on("webrtc:offer", (data) => {
      const { to, callId, sdp } = data;
      const recipientSocketId = userSocketMap.get(to);
      if (recipientSocketId) {
        io.to(recipientSocketId).emit("webrtc:offer", {
          callId,
          from: socket.handshake.query.userId,
          sdp,
        });
      }
    });

    socket.on("webrtc:answer", (data) => {
      const { to, callId, sdp } = data;
      const recipientSocketId = userSocketMap.get(to);
      if (recipientSocketId) {
        io.to(recipientSocketId).emit("webrtc:answer", { callId, sdp });
      }
    });

    socket.on("webrtc:ice", (data) => {
      const { to, callId, candidate } = data;
      const recipientSocketId = userSocketMap.get(to);
      if (recipientSocketId) {
        io.to(recipientSocketId).emit("webrtc:ice", { callId, candidate });
      }
    });

    // --- Group call signaling (mesh) ---
    socket.on("group:call:start", async (data) => {
      const { groupId, from, type } = data;
      let set = groupCallMembers.get(groupId);
      if (!set) {
        set = new Set();
        groupCallMembers.set(groupId, set);
      }
      try {
        const group = await Group.findById(groupId).populate("members");
        if (group && group.members) {
          group.members.forEach((m) => {
            const sid = userSocketMap.get(m._id.toString());
            if (sid && m._id.toString() !== from) {
              io.to(sid).emit("group:call:incoming", { groupId, from, type });
            }
          });
        }
      } catch (e) {
        console.error("Failed to notify group call start", e);
      }
      // Starter auto-joins list
      set.add(from);
    });

    socket.on("group:call:join", (data) => {
      const { groupId } = data;
      const userId = socket.handshake.query.userId;
      let set = groupCallMembers.get(groupId);
      if (!set) {
        set = new Set();
        groupCallMembers.set(groupId, set);
      }
      // send list of peers currently in call to the joiner
      io.to(socket.id).emit("group:call:peers", { peers: Array.from(set) });
      // notify existing peers about new peer
      for (const peerId of set) {
        const peerSock = userSocketMap.get(peerId);
        if (peerSock) io.to(peerSock).emit("group:call:new-peer", { userId });
      }
      set.add(userId);
    });

    socket.on("group:call:leave", (data) => {
      const { groupId } = data;
      const userId = socket.handshake.query.userId;
      const set = groupCallMembers.get(groupId);
      if (set) {
        set.delete(userId);
        for (const peerId of set) {
          const peerSock = userSocketMap.get(peerId);
          if (peerSock) io.to(peerSock).emit("group:call:left", { userId });
        }
      }
    });

    socket.on("group:call:end", (data) => {
      const { groupId } = data;
      const set = groupCallMembers.get(groupId);
      if (set) {
        for (const peerId of set) {
          const peerSock = userSocketMap.get(peerId);
          if (peerSock) io.to(peerSock).emit("group:call:ended", {});
        }
        groupCallMembers.delete(groupId);
      }
    });

    socket.on("group:webrtc:offer", (data) => {
      const { to, groupId, sdp } = data;
      const recipientSocketId = userSocketMap.get(to);
      if (recipientSocketId) {
        io.to(recipientSocketId).emit("group:webrtc:offer", {
          from: socket.handshake.query.userId,
          groupId,
          sdp,
        });
      }
    });

    socket.on("group:webrtc:answer", (data) => {
      const { to, groupId, sdp } = data;
      const recipientSocketId = userSocketMap.get(to);
      if (recipientSocketId) {
        io.to(recipientSocketId).emit("group:webrtc:answer", {
          from: socket.handshake.query.userId,
          groupId,
          sdp,
        });
      }
    });

    socket.on("group:webrtc:ice", (data) => {
      const { to, groupId, candidate } = data;
      const recipientSocketId = userSocketMap.get(to);
      if (recipientSocketId) {
        io.to(recipientSocketId).emit("group:webrtc:ice", {
          from: socket.handshake.query.userId,
          groupId,
          candidate,
        });
      }
    });

    socket.on("disconnect", () => disconnect(socket));
  });
};

export default setupSocket;
