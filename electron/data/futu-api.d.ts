declare module 'futu-api' {
  class ftWebsocket {
    websock: {
      websock?: WebSocket | null;
      state?: { closing?: boolean; login?: boolean };
      onerror?: (err: unknown) => void;
      onclose?: (event: unknown) => void;
      close?: () => void;
      killReconnectTimer?: () => void;
      isReadyConnect?: () => boolean;
    } | null;
    onlogin?: (ret: boolean, msg: unknown) => void;
    onPush?: (cmd: number, response: Record<string, unknown>) => void;
    onerror?: (err: unknown) => void;
    onclose?: (event: unknown) => void;

    start(ip: string, port: number, ssl: boolean, key: string): void;
    stop(): void;
    getConnID(): unknown;

    GetGlobalState(req: Record<string, unknown>): Promise<Record<string, unknown>>;
    Sub(req: Record<string, unknown>): Promise<Record<string, unknown>>;
    RegQotPush(req: Record<string, unknown>): Promise<Record<string, unknown>>;
    GetKL(req: Record<string, unknown>): Promise<Record<string, unknown>>;
    RequestHistoryKL(req: Record<string, unknown>): Promise<Record<string, unknown>>;
    GetSecuritySnapshot(req: Record<string, unknown>): Promise<Record<string, unknown>>;
    GetOrderBook(req: Record<string, unknown>): Promise<Record<string, unknown>>;
    GetTicker(req: Record<string, unknown>): Promise<Record<string, unknown>>;
  }

  export default ftWebsocket;
}
