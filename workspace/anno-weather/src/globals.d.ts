/**
 * 插件工程只用 SDK 类型（`types: []`，不引入 @types/node / DOM lib）。
 * 这里只声明运行期确实存在、且本工程用到的极少量 Node / 定时器全局：
 *   - require：加载 node:https（SDK 没有网络 API，见 weather/client.ts 说明）；
 *   - setTimeout / clearTimeout / setInterval / clearInterval：定时刷新与重试。
 * 声明保持最小面，避免把整个 Node 类型面引进来。
 *
 * ⚠ 本文件是**全局脚本声明**（没有 export/import），只供本工程（types: []）独立编译用。
 *   一旦被纳入带 @types/node 的主程序编译（如原程序 src/plugins/<id>/ 内置插件目录），
 *   会覆盖主程序的全局 require / 定时器类型（require 变成返回 unknown、丢失
 *   resolve/cache，electron 被推断为 {}）。主程序 tsconfig.json 的 exclude 已把
 *   src/plugins/<插件ID>/globals.d.ts 这类文件排除；复制进其它宿主工程时同样要隔离本文件。
 */

declare function require(id: string): unknown;

declare const process: { env: Record<string, string | undefined> };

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
