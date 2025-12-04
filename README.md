# Customer Care Socket Chat Demo

This is a simple **real-time chat demo** for a customer care scenario using **Socket.io** and **Redis**. Users can join a session, send messages, pause/resume the session, and end it. Once ended, the session cannot be reused.

---

## **Setup and Run**

1. **Install dependencies** (Node.js required):

```bash
npm install express socket.io redis uuid
```

2. **Start Redis** (if not already running):

```bash
redis-server
```

3. **Run the server**:

```bash
node server.js
```

4. **Open the frontend**:

- Open `client.html` in a browser (or any browser window).

---

## **Testing Workflow**

1. Open **two browser windows** (one normal, one incognito) to simulate two users.
2. Use the **same `sessionId`**, different `userId`s, and different `role`s (`customer` and `executive`).
3. Click **Join Session** in both windows.

   - You should see messages like:

     ```
     e1 joined the session
     c1 joined the session
     ```

4. **Start the session** (usually the executive starts).

   - Session state will update in both windows.

5. **Chat**: send messages from both participants.

   - Messages are displayed like a conversation: **your messages on right**, **others on left**.

6. **Pause** the session:

   - Messages cannot be sent while paused.
   - UI reflects the session state.

7. **Resume** the session:

   - Messaging is enabled again.

8. **End** the session:

   - Session becomes permanently ended.
   - Neither participant can rejoin or send messages.
   - Any new attempts to join with the same `sessionId` will fail.

---

### **Notes**

- Session states: `idle` → `started` → `paused` → `started` → `ended`.
- Messages are stored in Redis, so chat history is available to new participants before the session ends.
- Only the first participant can **start** a session; state transitions are enforced on the server.

This setup allows you to **simulate a real-time customer care chat** with multiple participants and state management.
