import { Server as SocketIOServer } from 'socket.io';
import { env } from '../config/env.js';
import { socketAuthMiddleware } from './socketAuthMiddleware.js';
import { setupSocketHandlers } from './socketHandlers.js';
import { RoomManager } from '../rooms/RoomManager.js';

let ioInstance = null;
let roomManagerInstance = null;

/**
 * Initialize Socket.IO server attached directly to the existing Express HTTP server.
 *
 * Enforces dual-layer CORS & WebSocket Handshake Origin verification:
 * - CORS options enforce allowed origins on HTTP polling transports.
 * - allowRequest enforces allowed origins on both WebSocket upgrades and polling handshakes.
 *
 * @param {import('http').Server} httpServer - Existing Node.js HTTP server instance
 * @returns {SocketIOServer} - The configured Socket.IO server
 */
export function initSocketServer(httpServer) {
  if (ioInstance) {
    return ioInstance;
  }

  // Allowed origin strictly matching existing express security configuration
  const allowedOrigin = env.CLIENT_URL || 'http://localhost:3000';

  ioInstance = new SocketIOServer(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!origin || origin === allowedOrigin) {
          return callback(null, true);
        }
        return callback(new Error(`CORS_NOT_ALLOWED: Origin '${origin}' is not authorized`), false);
      },
      methods: ['GET', 'POST'],
      credentials: true,
    },
    // Transport-level handshake origin verification for WebSocket upgrades
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      if (origin && origin !== allowedOrigin) {
        console.warn(`[SOCKET_ORIGIN_REJECTED] Handshake rejected for unauthorized origin: ${origin}`);
        return callback(new Error(`ORIGIN_REJECTED: Origin '${origin}' is not authorized`), false);
      }
      return callback(null, true);
    },
    transports: ['websocket', 'polling'],
    pingTimeout: 20000,
    pingInterval: 10000,
    maxHttpBufferSize: 1e6, // 1MB payload ceiling
  });

  // Attach handshake authentication middleware
  ioInstance.use(socketAuthMiddleware);

  // Initialize RoomManager
  roomManagerInstance = new RoomManager(ioInstance);

  // Register event routers and handlers
  setupSocketHandlers(ioInstance, roomManagerInstance);

  // Recover active rooms from database asynchronously
  roomManagerInstance.recoverActiveRooms().catch((err) => {
    console.warn('[ROOM_RECOVERY_WARNING]:', err.message);
  });

  console.log(`[SOCKET] Socket.IO initialized on existing HTTP server (Enforced Origin: ${allowedOrigin})`);
  return ioInstance;
}

/**
 * Get active Socket.IO server instance
 */
export function getSocketServer() {
  if (!ioInstance) {
    throw new Error('Socket.IO has not been initialized. Call initSocketServer(httpServer) first.');
  }
  return ioInstance;
}

/**
 * Get active RoomManager instance
 */
export function getRoomManager() {
  return roomManagerInstance;
}

/**
 * Gracefully close Socket.IO server and dispose rooms during process termination
 */
export async function closeSocketServer() {
  if (roomManagerInstance) {
    roomManagerInstance.dispose();
    roomManagerInstance = null;
  }

  if (!ioInstance) return;

  return new Promise((resolve) => {
    console.log('[SOCKET] Closing Socket.IO server and disconnecting clients...');
    ioInstance.close(() => {
      console.log('[SOCKET] All Socket.IO connections closed cleanly.');
      ioInstance = null;
      resolve();
    });
  });
}

export default {
  initSocketServer,
  getSocketServer,
  getRoomManager,
  closeSocketServer,
};
