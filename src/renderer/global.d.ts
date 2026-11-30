/// <reference types="vite/client" />
import type { TradingAPI } from '../shared/types.js';

declare global {
  interface Window {
    tradingAPI: TradingAPI;
  }
}

export {};
