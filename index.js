// server.js
import express from "express";
import http from "http";
import { Server } from "socket.io";
import { createClient } from "redis";
import { v4 as uuidv4 } from "uuid";

const REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";
const PORT = process.env.PORT || 3000;

const redis = createClient({ url: REDIS_URL });
await redis.connect();

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

// ----------------- Keys & helpers -----------------
const SESSION_PREFIX = "session:";
const CHAT_PREFIX = "chat:";

const sKey = (id) => `${SESSION_PREFIX}${id}`;
const cKey = (id) => `${CHAT_PREFIX}${id}`;

// async function getSession(sessionId) {
//   const raw = await redis.get(sKey(sessionId));
//   return raw ? JSON.parse(raw) : null;
// }

async function saveSession(session) {
  session.updatedAt = new Date().toISOString();
  await redis.set(sKey(session.sessionId), JSON.stringify(session));
}

async function appendChat(sessionId, entry) {
  await redis.rPush(cKey(sessionId), JSON.stringify(entry));
  // Optionally set TTL for chat list (if you want)
  // await redis.expire(cKey(sessionId), 60*60*24);
}

async function getChatHistory(sessionId, start = 0, end = -1) {
  const arr = await redis.lRange(cKey(sessionId), start, end);
  return arr.map((s) => JSON.parse(s));
}

// Valid state transitions
function validTransition(from, to) {
  const allowed = {
    idle: ["started"],
    started: ["paused", "ended"],
    paused: ["started", "ended"],
    ended: [],
  };
  return allowed[from] && allowed[from].includes(to);
}

// ----------------- Socket events -----------------
io.on("connection", (socket) => {
  console.log("socket connected", socket.id);

  // helper: emit error to single socket
  const emitError = (sock, code, message) => {
    sock.emit("action_error", { code, message });
  };

  // JOIN session: join room & load session (reject if session ended)
  socket.on("join_session", async ({ sessionId, userId, role } = {}) => {
    try {
      if (!sessionId || !userId || !role) {
        return emitError(
          socket,
          "invalid_payload",
          "sessionId, userId and role are required"
        );
      }

      const session = await getSession(sessionId);
      if (session && session.state === "ended") {
        // Session is permanently over — disallow join
        return emitError(
          socket,
          "session_ended",
          "Session has ended and cannot be reused."
        );
      }

      // Join the socket room
      await socket.join(sessionId);

      // If no session exists, create new
      let s = session;
      if (!s) {
        s = {
          sessionId,
          state: "idle",
          customerId: role === "customer" ? userId : null,
          executiveId: role === "executive" ? userId : null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        await saveSession(s);
      } else {
        // Fill missing participant if possible
        let changed = false;
        if (role === "customer" && !s.customerId) {
          s.customerId = userId;
          changed = true;
        }
        if (role === "executive" && !s.executiveId) {
          s.executiveId = userId;
          changed = true;
        }
        if (changed) await saveSession(s);
      }

      // Send session state to joining socket
      socket.emit("session_state", s);

      // Send chat history (if any). If no history, nothing happens
      const history = await getChatHistory(sessionId);
      history.forEach((m) => socket.emit("chat_message", m));

      // Notify room a participant joined
      io.to(sessionId).emit("participant_joined", { sessionId, userId, role });
      console.log(`user ${userId} (${role}) joined ${sessionId}`);
    } catch (err) {
      console.error("join_session error:", err);
      emitError(socket, "join_failed", err.message);
    }
  });

  // LIFECYCLE handler: start/pause/resume/end
  async function handleLifecycle(sock, payload = {}, targetState) {
    const { sessionId, userId } = payload || {};
    if (!sessionId || !userId) {
      return emitError(
        sock,
        "invalid_payload",
        "sessionId and userId required"
      );
    }

    const session = await getSession(sessionId);
    if (!session) {
      return emitError(sock, "session_not_found", "Session not found");
    }

    if (session.state === "ended") {
      return emitError(
        sock,
        "session_ended",
        "Session already ended; no further actions allowed."
      );
    }

    // Determine desired state for 'resume' which maps to 'started'
    // Here we pass the actual targetState param (started/paused/ended)
    if (!validTransition(session.state, targetState)) {
      return emitError(
        sock,
        "invalid_transition",
        `Cannot ${targetState} from ${session.state}`
      );
    }

    // Update state
    session.state = targetState;
    if (targetState === "started" && !session.startedAt)
      session.startedAt = new Date().toISOString();
    session.lastActionBy = userId;
    session.updatedAt = new Date().toISOString();

    await saveSession(session);

    // If ended -> permanently over (we keep record but disallow rejoin/use)
    if (targetState === "ended") {
      // Broadcast final state, then optionally do extra cleanup (we choose to keep record)
      io.to(sessionId).emit("session_state", session);
      // Optionally inform room and then close room sockets (not strictly necessary)
      io.to(sessionId).emit("session_ended", { sessionId, endedBy: userId });
      // Optionally remove all sockets from the room (not necessary, but prevents accidental reuse)
      const socketsInRoom = await io.in(sessionId).allSockets();
      for (const sid of socketsInRoom) {
        const s = io.sockets.sockets.get(sid);
        if (s) s.leave(sessionId);
      }
      console.log(`session ${sessionId} ended by ${userId}`);
      return;
    }

    // Broadcast new state for start/pause/resume
    io.to(sessionId).emit("session_state", session);
  }

  socket.on("start_session", async (payload) =>
    handleLifecycle(socket, payload, "started")
  );
  socket.on("pause_session", async (payload) =>
    handleLifecycle(socket, payload, "paused")
  );
  socket.on("resume_session", async (payload) =>
    handleLifecycle(socket, payload, "started")
  );
  socket.on("end_session", async (payload) =>
    handleLifecycle(socket, payload, "ended")
  );

  // CHAT: enforce state rules (no chat while paused or ended)
  socket.on("send_message", async ({ sessionId, userId, message } = {}) => {
    try {
      if (!sessionId || !userId || typeof message !== "string") {
        return emitError(
          socket,
          "invalid_payload",
          "sessionId, userId and message are required"
        );
      }
      const session = await getSession(sessionId);
      if (!session)
        return emitError(socket, "session_not_found", "Session not found");

      if (session.state === "paused") {
        return emitError(
          socket,
          "session_paused",
          "Session is paused. Cannot send messages."
        );
      }
      if (session.state === "ended") {
        return emitError(
          socket,
          "session_ended",
          "Session has ended. No more messages allowed."
        );
      }

      // OK to store & broadcast
      const entry = {
        id: uuidv4(),
        sessionId,
        userId,
        message,
        timestamp: new Date().toISOString(),
      };
      await appendChat(sessionId, entry);
      io.to(sessionId).emit("chat_message", entry);
    } catch (err) {
      console.error("send_message error:", err);
      emitError(socket, "send_failed", err.message);
    }
  });

  socket.on("disconnect", async () => {
    // Optionally handle disconnects (presence etc.)
    console.log("socket disconnected", socket.id);
  });
});

// Minimal express route for sanity
app.get("/", (req, res) => {
  res.send("Customer Care Socket Server is running");
});

server.listen(PORT, () => console.log(`Server listening on ${PORT}`));
