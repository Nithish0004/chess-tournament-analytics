import { Server as SocketIOServer } from 'socket.io';
import { env } from '../config/env.js';
import { socketAuthMiddleware } from './socketAuthMiddleware.js';
import { setupSocketHandlers } from './socketHandlers.js';

let ioInstance = null;

/**
 * Initialize Socket.IO server attached directly to the existing Express HTTP server.
 *
 * @param {import('http').Server} httpServer - Existing Node.js HTTP server instance
 * @returns {SocketIOServer} - The configured Socket.IO server
 */
export function initSocketServer(httpServer) {
  if (ioInstance) {
    return ioInstance;
  }

  // Define allowed CORS origins strictly matching existing express security configuration
  const allowedOrigin = env.CLIENT_URL || 'http://localhost:3000';

  ioInstance = new SocketIOServer(httpServer, {
    cors: {
      origin: (origin, callback) => {
        // Allow requests with no origin (e.g. mobile apps, curl, or server-to-server) or matching CLIENT_URL
        if (!origin || origin === allowedOrigin) {
          return callback(null, true);
        }
        return callback(new Error(`CORS_NOT_ALLOWED: Origin ${origin} is not authorized`), false);
      },
      methods: ['GET', 'POST'],
      credentials: true,
    },
    transports: ['websocket', 'polling'],
    pingTimeout: 20000,
    pingInterval: 10000,
    maxHttpBufferSize: 1e6, // 1MB payload ceiling
  });

  // Attach handshake authentication middleware
  ioInstance.use(socketAuthMiddleware);

  // Register event routers and handlers
  setupSocketHandlers(ioInstance);

  console.log(`[SOCKET] Socket.IO initialized on existing HTTP server (Allowed Origin: ${allowedOrigin})`);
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
 * Gracefully close Socket.IO server during process termination
 */
export async function closeSocketServer() {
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
  closeSocketServer,
};
