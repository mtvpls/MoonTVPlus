'use client';

// Compatibility only: the 4UTV Slim edition does not connect to room servers.
import type { ReactNode } from 'react';
import type { ChatMessage, Member, MusicSyncState, Room, RoomType, ScreenState, WatchRoomConfig } from '@/types/watch-room';
type WatchRoomSocket = import('@/lib/watch-room-socket').WatchRoomSocket;

interface WatchRoomContextType {
  socket: WatchRoomSocket | null;
  isConnected: boolean;
  reconnectFailed: boolean;
  currentRoom: Room | null;
  members: Member[];
  chatMessages: ChatMessage[];
  isOwner: boolean;
  isEnabled: boolean;
  config: WatchRoomConfig | null;

  // 房间操作
  createRoom: (data: {
    name: string;
    description: string;
    password?: string;
    isPublic: boolean;
    roomType: RoomType;
    userName: string;
  }) => Promise<Room>;
  joinRoom: (data: {
    roomId: string;
    password?: string;
    userName: string;
    ownerToken?: string;
  }) => Promise<{ room: Room; members: Member[] }>;
  leaveRoom: () => void;
  getRoomList: () => Promise<Room[]>;

  // 聊天
  sendChatMessage: (content: string, type?: 'text' | 'emoji') => void;

  // 播放控制（供 play/live 页面使用）
  updatePlayState: (state: any) => void;
  seekPlayback: (currentTime: number) => void;
  play: () => void;
  pause: () => void;
  changeVideo: (state: any) => void;
  changeLiveChannel: (state: any) => void;
  startScreenShare: (state: ScreenState) => void;
  stopScreenShare: () => void;
  changeMusic: (state: MusicSyncState) => void;
  updateMusicState: (state: MusicSyncState) => void;
  updateMusicQueue: (state: MusicSyncState) => void;
  playMusic: (state: MusicSyncState) => void;
  pauseMusic: (state: MusicSyncState) => void;
  seekMusic: (state: MusicSyncState) => void;
  clearRoomState: () => void;

  // 重连
  manualReconnect: () => Promise<void>;
}


const noop = () => undefined;
const retired = async (): Promise<never> => { throw new Error('Watch room retired'); };
const disabledContext: WatchRoomContextType = {
  socket: null, isConnected: false, reconnectFailed: false, currentRoom: null,
  members: [], chatMessages: [], isOwner: false, isEnabled: false, config: null,
  createRoom: retired, joinRoom: retired, leaveRoom: noop, getRoomList: async () => [],
  sendChatMessage: noop, updatePlayState: noop, seekPlayback: noop, play: noop, pause: noop,
  changeVideo: noop, changeLiveChannel: noop, startScreenShare: noop, stopScreenShare: noop,
  changeMusic: noop, updateMusicState: noop, updateMusicQueue: noop, playMusic: noop,
  pauseMusic: noop, seekMusic: noop, clearRoomState: noop, manualReconnect: async () => {},
};
export const useWatchRoomContext = (): WatchRoomContextType => disabledContext;
export const useWatchRoomContextSafe = (): WatchRoomContextType | null => null;
export function WatchRoomProvider({ children }: { children: ReactNode }) { return <>{children}</>; }
