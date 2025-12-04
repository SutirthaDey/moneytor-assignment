**Problem Statement (Draft Based on Interview Discussion)**

A company operates multiple customer-care centers and wants to build a real-time communication feature between customers and support executives.
Your task is to design and implement a socket-based system that manages these interactions.

The system should support the following requirements:

1. **Real-time Communication Using Sockets**
   Implement a communication channel between a customer and a support executive using WebSockets. (Voice calling is _not_ required; the focus is socket-based event communication.)

2. **Interaction Lifecycle Management**
   Each customer–executive session should support these states:

   - `start`
   - `pause`
   - `resume`
   - `end`

   The socket server must maintain the state of each interaction and correctly broadcast updates to the parties involved.

3. **State Persistence**
   When a customer or executive reconnects, the socket should remember the previous session state and restore it appropriately.

4. **Multiple Users**
   Assume the system must support interactions for **five users** concurrently (e.g., five customers or five executives).

5. **Deliverables**

   - A clear explanation of your architecture.
   - Socket events and their payload structure.
   - A simple backend implementation demonstrating the solution.
