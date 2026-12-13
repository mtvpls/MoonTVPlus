// 观影室的 Durable Object 实现。
//
// 这是 server.js 里 WatchRoomServer 的搬运：把 Socket.IO 服务端换成本文件实现
// 的 engine.io/socket.io 协议层（见 ./socket-io-protocol），把 `io` / `socket` 换成
// 直接对 WebSocket 收发。
//
// 为什么是「一个 hub DO 装所有房间」而不是「每房间一个 DO」：客户端是先 io() 建连、
// 之后才 emit room:create / room:join，建连那一刻拿不到 roomId，Worker 层没法按房间
// 做 idFromName 路由。所以整个观影室共用一个 DO 实例，房间用 Map 区分。
//
// 为什么用非休眠的 accept()（而不是 ctx.acceptWebSocket）：连接在、DO 就常驻内存，
// 房间状态就能像原 server.js 一样只放内存，不用为每次 play:seek 写 storage。

import type { ChatMessage, Member, Room, RoomType } from '@/types/watch-room';

import { WebSocketPair } from './cf-runtime';
import type { CfWebSocket, DurableObjectState } from './cf-runtime';
import {
  EIO_MESSAGE,
  EIO_PING,
  EIO_PONG,
  SIO_CONNECT,
  SIO_DISCONNECT,
  SIO_EVENT,
  decodeEngineFrame,
  decodeSocketPacket,
  encodeAck,
  encodeConnectAck,
  encodeEvent,
  encodeOpen,
} from './socket-io-protocol';

const PING_INTERVAL_MS = 25_000; // engine.io 心跳间隔（v4 由服务端发 ping）
const PING_TIMEOUT_MS = 20_000;
const TICK_MS = 10_000; // 定时器节拍，替代原 setInterval(…, 10000)
const STATE_CLEAR_MS = 30_000; // 房主静默多久清空播放状态
const ROOM_DELETE_MS = 5 * 60_000; // 房主静默多久删房间
const EMPTY_ROOM_GRACE_MS = 30_000; // 空房间保留多久

interface SocketMeta {
  ws: CfWebSocket;
  userId: string;
}

interface SocketRoomInfo {
  roomId: string;
  userId: string;
  userName: string;
  isOwner: boolean;
}

interface ClientJoinData {
  roomId: string;
  password?: string;
  userName: string;
  ownerToken?: string;
}

interface ClientCreateData {
  name: string;
  description: string;
  password?: string;
  isPublic: boolean;
  roomType?: RoomType;
  userName: string;
}

interface SignalingData {
  targetUserId: string;
  offer?: unknown;
  answer?: unknown;
  candidate?: unknown;
}

function generateRoomId(): string {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

function generateMessageId(): string {
  return `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}

export class WatchRoomHub {
  private ctx: DurableObjectState;

  private rooms = new Map<string, Room>();
  private members = new Map<string, Map<string, Member>>();
  private sockets = new Map<string, SocketMeta>();
  private socketToRoom = new Map<string, SocketRoomInfo>();
  private screenHelpers = new Map<string, string>(); // roomId -> helper socketId
  private helperToRoom = new Map<string, string>(); // helper socketId -> roomId
  private emptyRoomDeleteAt = new Map<string, number>(); // roomId -> 到期时间戳

  private lastPingAt = Date.now();
  private seq = 0;

  constructor(ctx: DurableObjectState, _env: unknown) {
    this.ctx = ctx;
  }

  // ---------------------------------------------------------------- 连接

  async fetch(request: Request): Promise<Response> {
    if ((request.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') {
      // 我们只实现 websocket 传输：客户端 transports 里 websocket 排在前面，实际不会走 polling
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();

    const socketId = this.nextSocketId();
    this.sockets.set(socketId, { ws: server, userId: socketId });

    server.addEventListener('message', (event) => this.onMessage(socketId, event));
    server.addEventListener('close', () => this.onClose(socketId));
    server.addEventListener('error', () => this.onClose(socketId));

    // engine.io 握手必须先于一切
    this.send(server, encodeOpen(socketId, PING_INTERVAL_MS, PING_TIMEOUT_MS));
    this.scheduleTick();

    return new Response(null, {
      status: 101,
      webSocket: client,
    } as ResponseInit & { webSocket: CfWebSocket });
  }

  private onMessage(socketId: string, event: { data: unknown }): void {
    const meta = this.sockets.get(socketId);
    if (!meta) return;

    const raw = typeof event.data === 'string' ? event.data : '';
    if (!raw) return;

    const { eio, payload } = decodeEngineFrame(raw);

    if (eio === EIO_PONG) return;
    if (eio === EIO_PING) {
      this.send(meta.ws, '3');
      return;
    }
    if (eio !== EIO_MESSAGE) return;

    const packet = decodeSocketPacket(payload);
    if (!packet) return;

    if (packet.type === SIO_CONNECT) {
      this.send(meta.ws, encodeConnectAck(socketId));
      return;
    }
    if (packet.type === SIO_DISCONNECT) {
      this.handleLeaveRoom(socketId, true);
      return;
    }
    if (packet.type === SIO_EVENT) {
      const [eventName, ...args] = packet.data;
      if (typeof eventName === 'string') {
        this.dispatch(socketId, eventName, args, packet.id);
      }
    }
  }

  private onClose(socketId: string): void {
    const helperRoomId = this.helperToRoom.get(socketId);
    if (helperRoomId) {
      this.helperToRoom.delete(socketId);
      if (this.screenHelpers.get(helperRoomId) === socketId) {
        this.screenHelpers.delete(helperRoomId);
        const room = this.rooms.get(helperRoomId);
        if (room && room.currentState?.type === 'screen') {
          room.currentState = null;
          this.toRoom(helperRoomId, 'screen:stop', []);
        }
      }
    }

    this.handleLeaveRoom(socketId, false);
    this.sockets.delete(socketId);
    this.scheduleTick();
  }

  // ---------------------------------------------------------------- 事件分发

  private dispatch(socketId: string, event: string, args: unknown[], ackId?: number): void {
    const meta = this.sockets.get(socketId);
    if (!meta) return;

    const ack = (payload: unknown): void => {
      if (ackId !== undefined) {
        this.send(meta.ws, encodeAck(ackId, [payload]));
      }
    };
    // The existing transport remains available, but all watch-room events are retired.
    if (/^(room|play|live|music|screen|chat|voice):/.test(event)) {
      ack({ success: false, error: 'Watch room retired' });
    }
  }

  private signalingPayload(event: string, socketId: string, data: SignalingData): unknown {
    if (event.endsWith('offer')) return { userId: socketId, offer: data.offer };
    if (event.endsWith('answer')) return { userId: socketId, answer: data.answer };
    return { userId: socketId, candidate: data.candidate };
  }

  // ---------------------------------------------------------------- 房间生命周期

  private handleLeaveRoom(socketId: string, isExplicitLeave = false): void {
    const info = this.socketToRoom.get(socketId);
    if (!info) return;

    const { roomId, userId, isOwner } = info;
    const roomMembers = this.members.get(roomId);

    if (roomMembers) {
      roomMembers.delete(userId);
      const room = this.rooms.get(roomId);
      if (room) room.memberCount = roomMembers.size;

      this.toRoom(roomId, 'room:member-left', [userId], socketId);

      if (isOwner && isExplicitLeave) {
        // 房主主动离开：立即解散，踢出所有成员
        this.toRoom(roomId, 'room:deleted', [{ reason: 'owner_left' }], socketId);
        for (const memberId of Array.from(roomMembers.keys())) {
          this.socketToRoom.delete(memberId);
        }
        this.deleteRoom(roomId, true);
      } else if (roomMembers.size === 0) {
        // 房主断线（等重连）或普通成员走空：保留一会儿再删，替代原 setTimeout
        this.emptyRoomDeleteAt.set(roomId, Date.now() + EMPTY_ROOM_GRACE_MS);
      }
    }

    this.socketToRoom.delete(socketId);
  }

  private deleteRoom(roomId: string, skipNotify = false): void {
    if (!skipNotify) {
      this.toRoom(roomId, 'room:deleted', []);
    }

    this.rooms.delete(roomId);
    this.members.delete(roomId);
    this.emptyRoomDeleteAt.delete(roomId);

    const helper = this.screenHelpers.get(roomId);
    if (helper) {
      this.helperToRoom.delete(helper);
      this.screenHelpers.delete(roomId);
    }
  }

  // ---------------------------------------------------------------- 定时器

  private scheduleTick(): void {
    if (this.sockets.size === 0 && this.rooms.size === 0) return;
    void this.ctx.storage.setAlarm(Date.now() + TICK_MS).catch(() => {});
  }

  async alarm(): Promise<void> {
    this.tick();
    this.scheduleTick();
  }

  private tick(): void {
    const now = Date.now();

    // engine.io 心跳：v4 是服务端主动 ping，客户端回 pong
    if (now - this.lastPingAt >= PING_INTERVAL_MS) {
      this.lastPingAt = now;
      for (const meta of Array.from(this.sockets.values())) {
        this.send(meta.ws, '2');
      }
    }

    // 空房间延迟删除
    for (const [roomId, deleteAt] of Array.from(this.emptyRoomDeleteAt)) {
      if (now >= deleteAt) {
        this.emptyRoomDeleteAt.delete(roomId);
        const roomMembers = this.members.get(roomId);
        if (!roomMembers || roomMembers.size === 0) {
          this.deleteRoom(roomId);
        }
      }
    }

    // 房主静默：先清状态，再删房间
    for (const [roomId, room] of Array.from(this.rooms)) {
      const idle = now - room.lastOwnerHeartbeat;

      if (idle > STATE_CLEAR_MS && room.currentState !== null) {
        room.currentState = null;
        this.toRoom(roomId, 'state:cleared', []);
      }
      if (idle > ROOM_DELETE_MS) {
        this.deleteRoom(roomId);
      }
    }
  }

  // ---------------------------------------------------------------- 收发辅助

  private send(ws: CfWebSocket, frame: string): void {
    try {
      ws.send(frame);
    } catch {
      // 连接已经关了，忽略
    }
  }

  /** 发给单个连接（对应 socket.io 的 socket.emit / io.to(socketId)） */
  private toSocket(targetUserId: string, event: string, args: unknown[]): void {
    const meta = this.sockets.get(targetUserId);
    if (meta) this.send(meta.ws, encodeEvent(event, args));
  }

  /** 发给房间里所有连接（对应 io.to(room)）；传 exceptSocketId 则排除发送者（对应 socket.to(room)） */
  private toRoom(roomId: string, event: string, args: unknown[], exceptSocketId?: string): void {
    for (const [id, meta] of Array.from(this.sockets)) {
      if (id === exceptSocketId) continue;
      if (this.socketToRoom.get(id)?.roomId === roomId) {
        this.send(meta.ws, encodeEvent(event, args));
      }
    }
  }

  private applyState(roomId: string, state: Room['currentState']): void {
    const room = this.rooms.get(roomId);
    if (room) room.currentState = state;
  }

  private nextSocketId(): string {
    this.seq += 1;
    return `s_${Date.now().toString(36)}_${this.seq}_${Math.random().toString(36).slice(2, 7)}`;
  }
}
