export type BackInterceptorHandler = () => boolean | void;

interface BackInterceptorEntry {
  id: number;
  handler: BackInterceptorHandler;
}

let nextInterceptorId = 1;
const interceptorStack: BackInterceptorEntry[] = [];

/**
 * 注册返回键拦截器（LIFO 栈，后打开的弹窗/弹层优先消费返回键）。
 * 回调默认视为已消费返回事件；仅当显式返回 `false` 时才继续向下传递。
 */
export function registerBackInterceptor(handler: BackInterceptorHandler): () => void {
  const id = nextInterceptorId++;
  interceptorStack.push({ id, handler });

  return () => {
    const idx = interceptorStack.findIndex((item) => item.id === id);
    if (idx !== -1) {
      interceptorStack.splice(idx, 1);
    }
  };
}

/**
 * 触发当前最顶层的返回键拦截器。
 * 返回 `true` 表示已由某个弹窗/弹层消费，调用方不应再继续路由回退。
 */
export function dispatchBackIntercept(): boolean {
  for (let i = interceptorStack.length - 1; i >= 0; i -= 1) {
    const entry = interceptorStack[i];
    if (!entry) continue;
    const result = entry.handler();
    if (result !== false) {
      return true;
    }
  }
  return false;
}

export function getBackInterceptorCount(): number {
  return interceptorStack.length;
}

export function clearBackInterceptorsForTest(): void {
  interceptorStack.length = 0;
}
