/**
 * 插件工程只用 SDK 类型（`types: []`，不引入 @types/node / DOM lib）。
 * 这里只声明运行期确实存在、且本工程用到的极少量 Node / 定时器全局：
 *   - require：加载 node:https（SDK 没有网络 API，见 weather/client.ts 说明）；
 *   - setTimeout / clearTimeout / setInterval / clearInterval：定时刷新与重试。
 * 声明保持最小面，避免把整个 Node 类型面引进来。
 */

declare function require(id: string): unknown;

declare function setTimeout(
  handler: (...args: unknown[]) => void,
  timeout?: number,
  ...args: unknown[]
): unknown;
declare function clearTimeout(handle: unknown): void;

declare function setInterval(
  handler: (...args: unknown[]) => void,
  timeout?: number,
  ...args: unknown[]
): unknown;
declare function clearInterval(handle: unknown): void;
