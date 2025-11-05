import { IoMdMore } from "react-icons/io";
import { IoIosSearch } from "react-icons/io";
import { FiPhone } from "react-icons/fi";
import { FiVideo } from "react-icons/fi";
import "./SingleChatHeader.css";
import { useAppStore } from "../../../store";
import { GET_GROUP_MEMBERS_ROUTE } from "../../../utils/constants";
import { useEffect } from "react";
import { apiClient } from "../../../lib/api-client";
import { HiUserGroup } from "react-icons/hi";
import { useSocket } from "../../../context/SocketContext";
import { createCallId } from "../../../lib/webrtc";

const SingleChatHeader = () => {
  const socket = useSocket();
  const {
    selectedChatData,
    selectedChatType,
    setActiveIcon,
    selectedChatMembers,
    setSelectedChatMembers,
    userInfo,
    setContactOrGroupProfile,
    setCallStatus,
    setCallType,
    setCallPeerId,
    setCallId,
    resetCall,
    isChatSearchOpen,
    setChatSearchOpen,
    isChatMenuOpen,
    setChatMenuOpen,
    nicknames,
    setGroupCallStatus,
    setGroupCallId,
  } = useAppStore();

  useEffect(() => {
    const getGroupMembers = async () => {
      try {
        const response = await apiClient.get(
          `${GET_GROUP_MEMBERS_ROUTE}/${selectedChatData._id}`,
          { withCredentials: true }
        );

        if (response.data.members) {
          setSelectedChatMembers(response.data.members);
        }
      } catch (error) {
        console.log(error);
      }
    };

    if (selectedChatData._id) {
      if (selectedChatType === "group") {
        getGroupMembers();
      }
    }
  }, [selectedChatData, selectedChatType, setSelectedChatMembers]);

  return (
    <div className="single-chat-header">
      <div className="user">
        <div
          className="avatar"
          onClick={() => {
            setContactOrGroupProfile(selectedChatData);
            setActiveIcon("contactOrGroupProfile");
          }}
        >
          {selectedChatData.name ? (
            // <img src="./avatar.png" className="img non-present" />
            <div className="img group-img">
              <HiUserGroup />
            </div>
          ) : selectedChatData.image ? (
            <img src={selectedChatData.image} alt="avatar" className="img" />
          ) : (
            <div className="img non-present">
              {selectedChatData.firstName && selectedChatData.lastName
                ? `${selectedChatData.firstName.charAt(
                    0
                  )} ${selectedChatData.lastName.charAt(0)}`
                : selectedChatData.firstName
                ? selectedChatData.firstName.charAt(0)
                : selectedChatData.lastName
                ? selectedChatData.lastName.charAt(0)
                : selectedChatData.email.charAt(0)}
            </div>
          )}
        </div>
        <div
          className="info"
          onClick={() => {
            setContactOrGroupProfile(selectedChatData);
            setActiveIcon("contactOrGroupProfile");
          }}
        >
          <div>
            {selectedChatType === "group" && selectedChatData.name}
            {selectedChatType === "contact" &&
              (nicknames?.[selectedChatData._id]
                ? nicknames[selectedChatData._id]
                : selectedChatData.firstName && selectedChatData.lastName
                ? `${selectedChatData.firstName} ${selectedChatData.lastName}`
                : selectedChatData.firstName
                ? selectedChatData.firstName
                : selectedChatData.lastName
                ? selectedChatData.lastName
                : selectedChatData.email)}
          </div>
          {selectedChatType === "group" ? (
            <div className="group-members">
              {selectedChatMembers.map((member, index) => (
                <span key={member.id} className="member">
                  {member.id === userInfo.id
                    ? "You"
                    : `${member.firstName} ${member.lastName}`}
                  {index < selectedChatMembers.length - 1 && `,\u00A0`}
                </span>
              ))}
            </div>
          ) : (
            <div>Last Seen</div>
          )}
        </div>
        <div></div>
      </div>
      <div className="icons">
        {selectedChatType === "contact" && (
          <div
            className="icon"
            onClick={() => {
              if (!socket) return;
              const id = createCallId();
              setCallType("audio");
              setCallPeerId(selectedChatData._id);
              setCallId(id);
              setCallStatus("ringing");
              socket.emit("call:invite", {
                callId: id,
                to: selectedChatData._id,
                from: userInfo.id,
                type: "audio",
              });
            }}
            title="Voice call"
          >
            <FiPhone />
          </div>
        )}
        {selectedChatType === "contact" && (
          <div
            className="icon"
            onClick={() => {
              if (!socket) return;
              const id = createCallId();
              setCallType("video");
              setCallPeerId(selectedChatData._id);
              setCallId(id);
              setCallStatus("ringing");
              socket.emit("call:invite", {
                callId: id,
                to: selectedChatData._id,
                from: userInfo.id,
                type: "video",
              });
            }}
            title="Video call"
          >
            <FiVideo />
          </div>
        )}
        {selectedChatType === "group" && (
          <div
            className="icon"
            onClick={() => {
              if (!socket) return;
              // Start group audio call
              setCallType("audio");
              setGroupCallStatus("ringing");
              setGroupCallId(selectedChatData._id);
              socket.emit("group:call:start", {
                groupId: selectedChatData._id,
                from: userInfo.id,
                type: "audio",
              });
              // Caller joins immediately
              socket.emit("group:call:join", { groupId: selectedChatData._id });
            }}
            title="Start group voice call"
          >
            <FiPhone />
          </div>
        )}
        {selectedChatType === "group" && (
          <div
            className="icon"
            onClick={() => {
              if (!socket) return;
              // Start group video call
              setCallType("video");
              setGroupCallStatus("ringing");
              setGroupCallId(selectedChatData._id);
              socket.emit("group:call:start", {
                groupId: selectedChatData._id,
                from: userInfo.id,
                type: "video",
              });
              socket.emit("group:call:join", { groupId: selectedChatData._id });
            }}
            title="Start group video call"
          >
            <FiVideo />
          </div>
        )}
        <div
          className="icon"
          title="Search in chat"
          onClick={() => setChatSearchOpen(!isChatSearchOpen)}
        >
          <IoIosSearch />
        </div>
        <div
          className="icon"
          title="More options"
          onClick={() => setChatMenuOpen(!isChatMenuOpen)}
        >
          <IoMdMore />
        </div>
      </div>
    </div>
  );
};

export default SingleChatHeader;
